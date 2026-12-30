import { bakeHslCube, type PointColorRule } from '../ts/color/hsl-pointcolor.ts';
import {
  bakeCurvesTex,
  FXR,
  MSK_PREVIEW_RENDER_TOKEN,
  mskTexDims,
  type FxrMaskInput,
  type FxrRenderParams,
} from './fxr-webgl.js';
import {
  bakeDehancerNegativeLut33,
  bakePrintMediumLut33,
  resolveFilmGrainParams,
} from './dehancer/film-chemistry.ts';
import { HSL_CHANNELS, angularHueDistance, clamp, inscribedRotateScale } from './edit-math.ts';
import { getLookById } from './looks-catalog.ts';
import { getPrintLutKey, loadBinaryLut, loadLookLut } from './lut-store.ts';
import type { ColorWheelValue, EditState, FilmLook, HealSpot, MaskLayer, PrintMediumId } from './types.ts';

function wheelToRgb(w: ColorWheelValue): [number, number, number] {
  const k = 0.4;
  return [
    k * w.x,
    k * (w.x * -0.5 + w.y * 0.8660254),
    k * (w.x * -0.5 - w.y * 0.8660254),
  ];
}

function buildCdlSop(edits: EditState): {
  active: boolean;
  slope: [number, number, number];
  offset: [number, number, number];
  power: [number, number, number];
} {
  const { lift, gamma, gain } = edits.wheels;
  const cc = edits.colorCopy;
  const ccAmt = cc.active ? cc.strength / 100 : 0;

  const liftRgb = wheelToRgb(lift);
  const gammaRgb = wheelToRgb(gamma);
  const gainRgb = wheelToRgb(gain);

  const offset: [number, number, number] = [
    liftRgb[0] + (lift.luma / 100) * 0.25 + cc.shadowShift[0] * ccAmt,
    liftRgb[1] + (lift.luma / 100) * 0.25 + cc.shadowShift[1] * ccAmt,
    liftRgb[2] + (lift.luma / 100) * 0.25 + cc.shadowShift[2] * ccAmt,
  ];
  const slope: [number, number, number] = [
    1 + gainRgb[0] + (gain.luma / 100) * 0.9 + cc.highlightShift[0] * ccAmt,
    1 + gainRgb[1] + (gain.luma / 100) * 0.9 + cc.highlightShift[1] * ccAmt,
    1 + gainRgb[2] + (gain.luma / 100) * 0.9 + cc.highlightShift[2] * ccAmt,
  ];
  const gammaVal: [number, number, number] = [
    Math.max(0.05, 1 + gammaRgb[0] + (gamma.luma / 100) * 0.9 + cc.midShift[0] * ccAmt),
    Math.max(0.05, 1 + gammaRgb[1] + (gamma.luma / 100) * 0.9 + cc.midShift[1] * ccAmt),
    Math.max(0.05, 1 + gammaRgb[2] + (gamma.luma / 100) * 0.9 + cc.midShift[2] * ccAmt),
  ];
  const power: [number, number, number] = [1 / gammaVal[0], 1 / gammaVal[1], 1 / gammaVal[2]];

  const active =
    Math.abs(offset[0]) > 1e-4 || Math.abs(offset[1]) > 1e-4 || Math.abs(offset[2]) > 1e-4 ||
    Math.abs(slope[0] - 1) > 1e-4 || Math.abs(slope[1] - 1) > 1e-4 || Math.abs(slope[2] - 1) > 1e-4 ||
    Math.abs(power[0] - 1) > 1e-4 || Math.abs(power[1] - 1) > 1e-4 || Math.abs(power[2] - 1) > 1e-4;

  return { active, slope, offset, power };
}

function buildGeomCanvas(
  src: HTMLCanvasElement | ImageBitmap,
  edits: EditState,
  applyCrop: boolean,
  applyHeal: boolean,
): HTMLCanvasElement {
  const { rotation, flipX, flipY, rect } = edits.crop;
  const straighten = edits.crop.straighten ?? 0;
  const sw = src.width;
  const sh = src.height;
  const rot90 = rotation === 90 || rotation === 270;
  const ow = rot90 ? sh : sw;
  const oh = rot90 ? sw : sh;

  const oriented = document.createElement('canvas');
  oriented.width = ow;
  oriented.height = oh;
  const octx = oriented.getContext('2d');
  if (octx) {
    octx.save();
    octx.translate(ow / 2, oh / 2);
    if (Math.abs(straighten) > 1e-4) {
      const sc = inscribedRotateScale(ow, oh, straighten);
      octx.scale(sc, sc);
      octx.rotate((straighten * Math.PI) / 180);
    }
    octx.rotate((rotation * Math.PI) / 180);
    octx.scale(flipX ? -1 : 1, flipY ? -1 : 1);
    octx.drawImage(src, -sw / 2, -sh / 2, sw, sh);
    octx.restore();

    if (applyHeal && edits.healSpots.length > 0) {
      applyHealSpots2D(octx, oriented, edits.healSpots);
    }
  }

  if (!applyCrop) return oriented;
  const isFull =
    Math.abs(rect.x) < 0.002 &&
    Math.abs(rect.y) < 0.002 &&
    Math.abs(rect.width - 1) < 0.002 &&
    Math.abs(rect.height - 1) < 0.002;
  if (isFull) return oriented;

  const cx = Math.max(0, Math.round(rect.x * ow));
  const cy = Math.max(0, Math.round(rect.y * oh));
  const cw = Math.max(1, Math.min(ow - cx, Math.round(rect.width * ow)));
  const ch = Math.max(1, Math.min(oh - cy, Math.round(rect.height * oh)));
  const cropped = document.createElement('canvas');
  cropped.width = cw;
  cropped.height = ch;
  cropped.getContext('2d')?.drawImage(oriented, cx, cy, cw, ch, 0, 0, cw, ch);
  return cropped;
}

function applyHealSpots2D(
  ctx: CanvasRenderingContext2D,
  canvas: HTMLCanvasElement,
  spots: readonly HealSpot[],
): void {
  const w = canvas.width;
  const h = canvas.height;
  const minDim = Math.min(w, h);
  const stamp = document.createElement('canvas');
  const sctx = stamp.getContext('2d');
  if (!sctx) return;

  for (const sp of spots) {
    const r = Math.max(4, Math.round(sp.radius * minDim));
    const d = r * 2;
    stamp.width = d;
    stamp.height = d;
    const dx = Math.round(sp.x * w);
    const dy = Math.round(sp.y * h);
    const sx = clamp(Math.round(sp.srcX * w) - r, 0, Math.max(0, w - d));
    const sy = clamp(Math.round(sp.srcY * h) - r, 0, Math.max(0, h - d));

    sctx.clearRect(0, 0, d, d);
    sctx.globalCompositeOperation = 'source-over';
    sctx.drawImage(canvas, sx, sy, d, d, 0, 0, d, d);
    sctx.globalCompositeOperation = 'destination-in';
    const inner = r * clamp(1 - sp.feather / 100, 0.05, 0.85);
    const grad = sctx.createRadialGradient(r, r, inner * 0.4, r, r, r);
    grad.addColorStop(0, 'rgba(0,0,0,1)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    sctx.fillStyle = grad;
    sctx.fillRect(0, 0, d, d);
    ctx.drawImage(stamp, dx - r, dy - r);
  }
}

function rasterizeBrushMasks(masks: readonly MaskLayer[], w: number, h: number): { tex1: Uint8Array; tex2: Uint8Array } {
  const tex1 = new Uint8Array(w * h * 4);
  const tex2 = new Uint8Array(w * h * 4);
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  if (!ctx) return { tex1, tex2 };
  const minDim = Math.min(w, h);

  masks.slice(0, 8).forEach((m, slot) => {
    if (m.type !== 'brush' || !m.strokes?.length) return;
    ctx.clearRect(0, 0, w, h);
    for (const pt of m.strokes) {
      const r = Math.max(2, pt.r * minDim);
      const px = pt.x * w;
      const py = pt.y * h;
      const inner = r * clamp(1 - m.feather / 100, 0.05, 0.75);
      const grad = ctx.createRadialGradient(px, py, inner, px, py, r);
      grad.addColorStop(0, 'rgba(255,255,255,0.85)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
    }
    const data = ctx.getImageData(0, 0, w, h).data;
    const target = slot < 4 ? tex1 : tex2;
    const ch = slot % 4;
    for (let i = 0, p = 0; i < data.length; i += 4, p += 4) {
      target[p + ch] = data[i + 3];
    }
  });
  return { tex1, tex2 };
}

function buildFxrParams(
  edits: EditState,
  look: FilmLook,
  hasLut: boolean,
  hasPrint: boolean,
  printMix: number,
): FxrRenderParams {
  const cc = edits.colorCopy;
  const ccAmt = cc.active ? cc.strength / 100 : 0;
  const cdl = buildCdlSop(edits);
  const isChem = Boolean(look.chemistry);
  // Real Dehancer stocks bake pushPull, density, and compression into their negative LUT;
  // optical print runs post-grain in FXR's printLut slot.
  const effPush = isChem ? 0 : edits.pushPull;
  const effDensity = isChem ? 0 : edits.filmDensity;
  const effComp = isChem ? 0 : edits.filmCompression;
  const densitySat = effDensity > 0 ? -(effDensity / 100) * 0.08 : 0;
  const densityCon = effDensity > 0 ? (effDensity / 100) * 0.14 : 0;
  const effHalation = edits.halation;
  const effBloom = edits.bloom;

  const hasHsl = Boolean(
    HSL_CHANNELS.some((c) => edits.hsl[c.id].hue || edits.hsl[c.id].saturation || edits.hsl[c.id].luminance) ||
      (edits.pointColor.active &&
        (edits.pointColor.hueShift || edits.pointColor.satShift || edits.pointColor.lumShift)),
  );

  const hasCurves =
    edits.fade > 0 ||
    effComp > 0 ||
    (['rgb', 'red', 'green', 'blue'] as const).some(
      (ch) => edits.curves[ch].length !== 2 || edits.curves[ch].some((p) => Math.abs(p.x - p.y) > 0.004),
    );

  const fxrMasks: FxrMaskInput[] = edits.masks.slice(0, 8).map((m) => {
    const rad = (m.angle * Math.PI) / 180;
    const y0Dom = m.y - Math.sin(rad) * m.radiusX;
    const y1Dom = m.y + Math.sin(rad) * m.radiusX;
    return {
      id: m.id,
      type: m.type,
      cx: m.x,
      cy: 1 - m.y,
      rx: m.radiusX,
      ry: m.radiusY,
      x0: m.x - Math.cos(rad) * m.radiusX,
      y0: 1 - y0Dom,
      x1: m.x + Math.cos(rad) * m.radiusX,
      y1: 1 - y1Dom,
      feather: (m.feather / 100) * 0.5,
      invert: m.inverted,
      muted: !m.enabled,
      amount: 100,
      exp: m.exposure,
      con: m.contrast / 200,
      temp: m.temperature / 100,
      hi: (m.highlights ?? 0) / 100,
      sh: (m.shadows ?? 0) / 100,
      sat: m.saturation / 100,
    };
  });

  return {
    lutKey: hasLut ? look.id : '',
    lut: hasLut,
    lutMix: edits.lookStrength / 100,
    print: hasPrint,
    printMix,
    curves: hasCurves,
    cdl: cdl.active,
    cdlSOP: { slope: cdl.slope, offset: cdl.offset, power: cdl.power },
    hsl: hasHsl,
    masks: fxrMasks,
    adjust: {
      enabled: true,
      exposure: edits.exposure + effPush * 0.65,
      contrast: edits.contrast / 200 + effPush * 0.08 + densityCon + cc.contrastDelta * ccAmt,
      highlights: edits.highlights / 100,
      shadows: edits.shadows / 100,
      whites: edits.whites / 100,
      blacks: edits.blacks / 100,
      temp: edits.temperature / 100,
      tint: edits.tint / 100,
      vibrance: edits.vibrance / 100,
      saturation: edits.saturation / 100 + densitySat + cc.saturationDelta * ccAmt,
      skin: edits.skinTone / 100,
      clarity: edits.clarity / 500,
      texture: (edits.clarity * 0.55 + edits.texture) / 400,
      dehaze: edits.dehaze / 100,
      sharpness: edits.sharpen / 500,
    },
    nr: {
      luma: edits.denoise / 100,
      color: (edits.denoise * 0.85) / 100,
    },
    grain: resolveFilmGrainParams(edits, look),
    halation: {
      enabled: effHalation > 0,
      amount: effHalation,
      radius: 6,
      noRemjet: !!look.noRemjet,
    },
    bloom: {
      enabled: effBloom > 0,
      amount: effBloom,
      radius: 12,
      threshold: 0.12,
    },
    artifacts: {
      enabled: edits.lightLeak > 0,
      dust: 0,
      scratch: 0,
      leak: edits.lightLeak,
      seed: 7.7,
    },
    vignette: edits.vignette / 100,
  };
}

export class GpuEditEngine {
  private fxr: FXR | null = null;
  private boundCanvas: HTMLCanvasElement | null = null;
  private lastLutKey = '__none__';
  private lastPrintKey = '__none__';
  private lastHslSig = '';
  private lastCurveSig = '';
  private lastMaskSig = '';
  private lastGeomSig = '';
  private preparedCanvas: HTMLCanvasElement | null = null;
  private hslMemo = new Map<string, Uint8Array>();
  private pendingSync: WebGLSync | null = null;
  private pendingSyncTs = 0;

  isGpuBusy(): boolean {
    const gl = this.fxr?.gl;
    if (!this.pendingSync || !gl) return false;
    if (gl.isContextLost()) {
      this.pendingSync = null;
      return false;
    }
    const status = gl.getSyncParameter(this.pendingSync, gl.SYNC_STATUS);
    if (status === gl.SIGNALED || performance.now() - this.pendingSyncTs > 6000) {
      gl.deleteSync(this.pendingSync);
      this.pendingSync = null;
      return false;
    }
    return true;
  }

  ensureRenderer(canvas: HTMLCanvasElement): FXR | null {
    if (this.fxr && this.boundCanvas === canvas && this.fxr.ok) {
      return this.fxr;
    }
    this.fxr = new FXR(canvas);
    this.boundCanvas = canvas;
    this.pendingSync = null;
    this.pendingSyncTs = 0;
    this.lastLutKey = '__none__';
    this.lastPrintKey = '__none__';
    this.lastHslSig = '';
    this.lastCurveSig = '';
    this.lastMaskSig = '';
    this.lastGeomSig = '';
    return this.fxr.ok ? this.fxr : null;
  }

  invalidateSource(): void {
    this.lastGeomSig = '';
    this.preparedCanvas = null;
  }

  async render(
    canvas: HTMLCanvasElement,
    source: HTMLCanvasElement | ImageBitmap,
    edits: EditState,
    userLooks: readonly FilmLook[],
    opts: {
      isCropMode?: boolean;
      showOriginal?: boolean;
      coarseHsl?: boolean;
      previewMaskIndex?: number;
      showMaskOverlay?: boolean;
    } = {},
  ): Promise<{ width: number; height: number }> {
    const fxr = this.ensureRenderer(canvas);
    if (!fxr) return { width: source.width, height: source.height };

    const applyCrop = !opts.isCropMode;
    const applyHeal = !opts.showOriginal;
    const healSig = applyHeal ? JSON.stringify(edits.healSpots) : 'noheal';
    const cropSig = applyCrop
      ? JSON.stringify(edits.crop)
      : `${edits.crop.rotation}|${edits.crop.flipX}|${edits.crop.flipY}|${(edits.crop.straighten ?? 0).toFixed(2)}`;
    const geomSig = `${source.width}x${source.height}|${cropSig}|${healSig}`;

    if (geomSig !== this.lastGeomSig || !this.preparedCanvas) {
      this.preparedCanvas = buildGeomCanvas(source, edits, applyCrop, applyHeal);
      fxr.setImage(this.preparedCanvas);
      this.lastGeomSig = geomSig;
    }

    const pw = this.preparedCanvas.width;
    const ph = this.preparedCanvas.height;

    if (opts.showOriginal) {
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw;
        canvas.height = ph;
      }
      fxr.render({ adjust: { enabled: false }, lut: false, print: false, curves: false, hsl: false, cdl: false }, pw, ph);
      return { width: pw, height: ph };
    }

    const look = getLookById(edits.lookId, userLooks);
    const isChem = Boolean(look.chemistry);
    const chemOpts = isChem
      ? {
          filmPush: edits.pushPull,
          colorDensity: edits.filmDensity,
          filmCompression: edits.filmCompression,
        }
      : undefined;
    let hasLut = false;
    const lutId =
      look.id === 'original'
        ? ''
        : isChem
          ? `${look.id}|neg|${edits.pushPull.toFixed(2)}|${Math.round(edits.filmDensity)}|${Math.round(edits.filmCompression)}`
          : look.id;
    if (lutId !== this.lastLutKey) {
      if (lutId) {
        try {
          const lut = isChem
            ? bakeDehancerNegativeLut33(look.id, look.chemistry!, chemOpts)
            : await loadLookLut(look);
          if (lut) {
            fxr.setLUT(lut);
            this.lastLutKey = lutId;
            hasLut = true;
          } else {
            fxr.setLUT(null);
            this.lastLutKey = '';
          }
        } catch {
          fxr.setLUT(null);
          this.lastLutKey = '';
        }
      } else {
        fxr.setLUT(null);
        this.lastLutKey = '';
      }
    } else {
      hasLut = !!this.lastLutKey;
    }

    let hasPrint = false;
    let printMix = 1;
    if (isChem) {
      const stockPrint: Exclude<PrintMediumId, 'auto'> =
        look.defaultPrint && look.defaultPrint !== 'auto'
          ? look.defaultPrint
          : look.chemistry!.printMedium;
      const activePrintId = edits.printMedium !== 'auto' ? edits.printMedium : stockPrint;
      const printKey = `chem-print:${activePrintId}`;
      if (printKey !== this.lastPrintKey) {
        fxr.setPrintLUT(bakePrintMediumLut33(activePrintId));
        this.lastPrintKey = printKey;
      }
      hasPrint = true;
      printMix =
        edits.printMedium === 'auto' || edits.printMedium === stockPrint
          ? edits.lookStrength / 100
          : 1;
    } else {
      const stockPrint = look.defaultPrint ?? 'linear-scan';
      const printKey = getPrintLutKey(edits.printMedium, look) ?? '';
      if (printKey !== this.lastPrintKey) {
        if (printKey) {
          try {
            const pLut = await loadBinaryLut(printKey);
            fxr.setPrintLUT(pLut);
            this.lastPrintKey = printKey;
            hasPrint = true;
          } catch {
            fxr.setPrintLUT(null);
            this.lastPrintKey = '';
          }
        } else {
          fxr.setPrintLUT(null);
          this.lastPrintKey = '';
        }
      } else {
        hasPrint = !!this.lastPrintKey;
      }
      printMix =
        look.id !== 'original' && (edits.printMedium === 'auto' || edits.printMedium === stockPrint)
          ? edits.lookStrength / 100
          : 1;
    }

    // Bake unified 8-tone HSL + optional per-tone custom targetHue/range into 33^3 cube
    const hA: Record<string, number> = {};
    const sA: Record<string, number> = {};
    const lA: Record<string, number> = {};
    const pts: PointColorRule[] = [];
    for (const ch of HSL_CHANNELS) {
      const v = edits.hsl[ch.id];
      const hasShift = Boolean(v.hue || v.saturation || v.luminance);
      const hasCustomTarget = v.targetHue !== undefined && angularHueDistance(v.targetHue, ch.hueDeg) >= 1;
      const hasCustomRange = v.range !== undefined && Math.abs(v.range - ch.defaultRange) >= 0.5;
      if (hasShift && (hasCustomTarget || hasCustomRange)) {
        const tgtHue = v.targetHue ?? ch.hueDeg;
        const tgtRange = v.range ?? ch.defaultRange;
        pts.push({
          enabled: true,
          h: (((tgtHue % 360) + 360) % 360) / 360,
          s: -1,
          range: clamp(((tgtRange - 10.8) / 79.2) * 100, 0, 100),
          smoothness: 55,
          hue: v.hue * 2,
          sat: v.saturation,
          lum: v.luminance,
        });
        hA[ch.band] = 0;
        sA[ch.band] = 0;
        lA[ch.band] = 0;
      } else {
        hA[ch.band] = v.hue * 0.9;
        sA[ch.band] = v.saturation;
        lA[ch.band] = v.luminance;
      }
    }
    // Backwards-compatible fallback for any unmigrated legacy pointColor edit
    if (
      edits.pointColor.active &&
      (edits.pointColor.hueShift || edits.pointColor.satShift || edits.pointColor.lumShift)
    ) {
      pts.push({
        enabled: true,
        h: (((edits.pointColor.targetHue % 360) + 360) % 360) / 360,
        s: edits.pointColor.targetSat,
        range: clamp(((edits.pointColor.range - 12) / 48) * 100, 0, 100),
        smoothness: 55,
        hue: edits.pointColor.hueShift * 2,
        sat: edits.pointColor.satShift,
        lum: edits.pointColor.lumShift,
      });
    }
    const ptsOrNull = pts.length > 0 ? pts : null;

    const hslSig = `${opts.coarseHsl ? 'c' : 'f'}|${JSON.stringify([hA, sA, lA, ptsOrNull])}`;
    if (hslSig !== this.lastHslSig) {
      let cube = this.hslMemo.get(hslSig);
      if (!cube) {
        cube = bakeHslCube(hA, sA, lA, ptsOrNull, 33, opts.coarseHsl ? 2 : 1);
        this.hslMemo.set(hslSig, cube);
        if (this.hslMemo.size > 6) {
          const oldest = this.hslMemo.keys().next().value;
          if (oldest) this.hslMemo.delete(oldest);
        }
      }
      fxr.setHslLUT(cube);
      this.lastHslSig = hslSig;
    }

    // Bake Tone Curves + Fade + Highlight Compression (skip compression if baked in Dehancer LUT)
    const curveComp = isChem ? 0 : edits.filmCompression;
    const curveSig = JSON.stringify([edits.curves, edits.fade, curveComp]);
    if (curveSig !== this.lastCurveSig) {
      const toPairs = (arr: { x: number; y: number }[]): [number, number][] => arr.map((p) => [p.x, p.y]);
      const tex = bakeCurvesTex(
        {
          rgb: toPairs(edits.curves.rgb),
          red: toPairs(edits.curves.red),
          green: toPairs(edits.curves.green),
          blue: toPairs(edits.curves.blue),
        },
        edits.fade,
        curveComp,
      );
      fxr.setCurveTex(tex);
      this.lastCurveSig = curveSig;
    }

    // Rasterize brush masks if any exist
    const hasBrush = edits.masks.some((m) => m.type === 'brush' && m.strokes?.length);
    if (hasBrush) {
      const dims = mskTexDims(pw, ph);
      const maskSig = `${dims.w}x${dims.h}|${JSON.stringify(
        edits.masks.map((m) => (m.type === 'brush' ? [m.id, m.feather, m.strokes?.length ?? 0, m.strokes?.[m.strokes.length - 1]] : null)),
      )}`;
      if (maskSig !== this.lastMaskSig) {
        const { tex1, tex2 } = rasterizeBrushMasks(edits.masks, dims.w, dims.h);
        fxr.setMaskTex(tex1, dims.w, dims.h);
        fxr.setMaskTex2(tex2, dims.w, dims.h);
        this.lastMaskSig = maskSig;
      }
    }

    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }

    const params = buildFxrParams(edits, look, hasLut, hasPrint, printMix);
    fxr.render(params, pw, ph, {
      glowScale: pw > 1200 ? 2 : 1,
      lutCache: true,
      truncRefW: pw,
      seed: 1.0,
      previewOnly: opts.showMaskOverlay ? MSK_PREVIEW_RENDER_TOKEN : undefined,
      showSel: opts.showMaskOverlay && opts.previewMaskIndex != null ? opts.previewMaskIndex : -1,
      showSelOpacity: 0.45,
      showSelColor: [0.95, 0.25, 0.25],
    });
    const gl = fxr.gl;
    if (gl && !gl.isContextLost() && typeof gl.fenceSync === 'function') {
      if (this.pendingSync) gl.deleteSync(this.pendingSync);
      this.pendingSync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      this.pendingSyncTs = performance.now();
      gl.flush();
    }
    return { width: pw, height: ph };
  }

  getPreparedCanvas(): HTMLCanvasElement | null {
    return this.preparedCanvas;
  }

  async exportToBlob(
    source: HTMLCanvasElement | ImageBitmap,
    edits: EditState,
    userLooks: readonly FilmLook[],
    opts: { maxEdge: number; format: 'image/jpeg' | 'image/webp' | 'image/png'; quality: number },
  ): Promise<{ blob: Blob; width: number; height: number }> {
    const geom = buildGeomCanvas(source, edits, true, true);
    const scale = opts.maxEdge > 0 ? Math.min(1, opts.maxEdge / Math.max(geom.width, geom.height)) : 1;
    const w = Math.max(1, Math.round(geom.width * scale));
    const h = Math.max(1, Math.round(geom.height * scale));

    const target = document.createElement('canvas');
    target.width = w;
    target.height = h;
    if (w !== geom.width || h !== geom.height) {
      const tctx = target.getContext('2d');
      tctx?.drawImage(geom, 0, 0, w, h);
    } else {
      target.getContext('2d')?.drawImage(geom, 0, 0);
    }

    const offscreen = document.createElement('canvas');
    offscreen.width = w;
    offscreen.height = h;
    const exporter = new GpuEditEngine();
    await exporter.render(offscreen, target, edits, userLooks, { isCropMode: true, showOriginal: false });

    const blob = await new Promise<Blob>((resolve, reject) => {
      offscreen.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Export encode failed'))),
        opts.format,
        opts.format === 'image/png' ? undefined : clamp(opts.quality / 100, 0.1, 1),
      );
    });
    offscreen.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
    return { blob, width: w, height: h };
  }

  dispose(): void {
    const gl = this.fxr?.gl;
    if (this.pendingSync && gl && !gl.isContextLost()) {
      gl.deleteSync(this.pendingSync);
    }
    this.pendingSync = null;
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    this.fxr = null;
    this.boundCanvas = null;
    this.preparedCanvas = null;
  }
}
