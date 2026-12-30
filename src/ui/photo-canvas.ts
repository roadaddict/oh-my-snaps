import {
  clamp,
  computeHueHistogram,
  computeRgbHistogram,
  constrainCropRect,
  getAspectRatioValue,
  getOrientedDimensions,
  hitTestMaskAtPoint,
  hslToHex,
  inscribedRotateScale,
  rgbToHsl,
} from '../engine/edit-math.ts';
import type { GpuEditEngine } from '../engine/gpu-pipeline.ts';
import type { CropRect, EditState, FilmLook, HealSpot, HistogramData, MaskLayer } from '../engine/types.ts';

export interface ColorSampleMarker {
  x: number;
  y: number;
  hex: string;
  label: string;
}

export interface PhotoCanvasCallbacks {
  getEdits: () => EditState;
  getUserLooks: () => FilmLook[];
  onCropRectChange: (rect: CropRect) => void;
  onCropCommit?: () => void;
  onUpdateMask: (id: string, patch: Partial<MaskLayer>, commit?: boolean) => void;
  onTapCreateSpot?: (nx: number, ny: number) => void;
  onSelectMask?: (maskId: string) => void;
  onAddHealSpot: (spot: HealSpot) => void;
  onPickColorAt?: (sample: { hue: number; sat: number; lum: number; hex: string; x: number; y: number }) => void;
  onRgbHistogram?: (hist: HistogramData) => void;
}

export interface PhotoCanvasState {
  isCropMode: boolean;
  showOriginal: boolean;
  splitCompare: boolean;
  showHistogram: boolean;
  needRgbHistogram?: boolean;
  isMaskMode: boolean;
  selectedMaskId: string | null;
  showMaskOverlay: boolean;
  isRetouchMode: boolean;
  fixSpotHint?: boolean;
  tapToCreateSpot?: boolean;
  pickExistingSpot?: boolean;
  spotReadoutLabel?: string | null;
  directColorPick?: boolean;
  colorSampleMarker?: ColorSampleMarker | null;
  healSize: number;
  healFeather: number;
  coarseHsl: boolean;
}

export interface PhotoCanvasHandle {
  el: HTMLElement;
  setSource: (source: HTMLCanvasElement | ImageBitmap) => void;
  render: (state: PhotoCanvasState) => Promise<void>;
  getHueHistogram: () => number[];
  getLumaHistogram: () => number[];
  getRgbHistogram: () => HistogramData | null;
  getOutputDimensions: () => { width: number; height: number };
  getEditedCanvas: () => HTMLCanvasElement;
  zoomIn: () => void;
  zoomOut: () => void;
  resetZoom: () => void;
  setPeekOriginal: (on: boolean) => void;
  setSpotReadout: (label: string | null) => void;
  setColorMarkerLabel: (label: string) => void;
  syncFlags: (flags: Partial<PhotoCanvasState>) => void;
  isGpuBusy: () => boolean;
  clearOverlays: () => void;
  dispose: () => void;
}

type DragHandle = 'move' | 'nw' | 'ne' | 'sw' | 'se' | 'n' | 's' | 'e' | 'w';

const SE_ANGLE = (35 * Math.PI) / 180;

function computeLumaHist64(pixels: Uint8ClampedArray): number[] {
  const bins = new Float32Array(64);
  const step = Math.max(4, Math.floor(pixels.length / (4 * 4800)) * 4);
  for (let i = 0; i < pixels.length; i += step) {
    const lum = pixels[i] * 0.2126 + pixels[i + 1] * 0.7152 + pixels[i + 2] * 0.0722;
    bins[clamp(Math.round(lum), 0, 255) >> 2]++;
  }
  let max = 1;
  for (let i = 1; i < 63; i++) if (bins[i] > max) max = bins[i];
  return Array.from(bins, (v) => clamp(v / max, 0, 1));
}

export function createPhotoCanvas(
  engine: GpuEditEngine,
  cb: PhotoCanvasCallbacks,
): PhotoCanvasHandle {
  const el = document.createElement('div');
  el.className = 'oms-stage';

  const frame = document.createElement('div');
  frame.className = 'oms-stage-frame';

  const editedCanvas = document.createElement('canvas');
  editedCanvas.className = 'oms-stage-canvas';
  editedCanvas.setAttribute('aria-label', 'Edited photo preview');

  const origCanvas = document.createElement('canvas');
  origCanvas.className = 'oms-stage-orig';
  origCanvas.hidden = true;

  const splitLine = document.createElement('div');
  splitLine.className = 'oms-split-line';
  splitLine.hidden = true;
  splitLine.innerHTML = '<span class="oms-split-handle" aria-hidden="true">‹ ›</span>';

  const histWrap = document.createElement('canvas');
  histWrap.className = 'oms-hist-overlay oms-fade-on-scrub';
  histWrap.width = 160;
  histWrap.height = 56;
  histWrap.hidden = true;

  const overlay = document.createElement('div');
  overlay.className = 'oms-stage-overlay';

  const origPill = document.createElement('span');
  origPill.className = 'oms-orig-pill';
  origPill.textContent = 'ORIGINAL';
  origPill.hidden = true;

  const zoomPill = document.createElement('button');
  zoomPill.type = 'button';
  zoomPill.className = 'oms-zoom-pill oms-fade-on-scrub';
  zoomPill.hidden = true;
  zoomPill.setAttribute('aria-label', 'Reset zoom to 1x');

  const spotHintPill = document.createElement('button');
  spotHintPill.type = 'button';
  spotHintPill.className = 'oms-spot-hint-pill oms-fade-on-scrub';
  spotHintPill.textContent = 'Touch a spot to edit just there';
  spotHintPill.hidden = true;
  spotHintPill.addEventListener('click', (e) => {
    e.stopPropagation();
    cb.onTapCreateSpot?.(0.5, 0.5);
  });

  frame.append(editedCanvas, origCanvas, splitLine, overlay);
  el.append(frame, origPill, zoomPill, spotHintPill, histWrap);

  let source: HTMLCanvasElement | ImageBitmap | null = null;
  let lastState: PhotoCanvasState = {
    isCropMode: false,
    showOriginal: false,
    splitCompare: false,
    showHistogram: false,
    isMaskMode: false,
    selectedMaskId: null,
    showMaskOverlay: false,
    isRetouchMode: false,
    fixSpotHint: false,
    tapToCreateSpot: false,
    pickExistingSpot: false,
    spotReadoutLabel: null,
    directColorPick: false,
    colorSampleMarker: null,
    healSize: 32,
    healFeather: 55,
    coarseHsl: false,
  };
  let outDims = { width: 0, height: 0 };
  let splitPos = 0.5;
  let cachedHueHist: number[] = [];
  let cachedLumaHist: number[] = [];
  let cachedRgbHist: HistogramData | null = null;
  let cachedRgbHistSig = '';
  let lastRgbHistAt = 0;
  let rgbHistTimer = 0;
  let sampleCanvas: HTMLCanvasElement | null = null;
  let sampleCtx: CanvasRenderingContext2D | null = null;
  let cachedSourceSig = '';
  let cachedOrigSig = '';
  let lastRenderSig = '';
  let renderSeq = 0;

  // Zoom & Pan state
  let zoomScale = 1;
  let panX = 0;
  let panY = 0;
  let peekingOrig = false;
  let holdingOrig = false;
  let holdTimer = 0;

  const isOverlayInteractive = () =>
    lastState.isCropMode || lastState.isMaskMode || lastState.isRetouchMode;

  const clampPan = () => {
    const fw = frame.offsetWidth || editedCanvas.clientWidth || 300;
    const fh = frame.offsetHeight || editedCanvas.clientHeight || 300;
    const maxX = Math.max(0, ((zoomScale - 1) * fw) / 2);
    const maxY = Math.max(0, ((zoomScale - 1) * fh) / 2);
    panX = clamp(panX, -maxX, maxX);
    panY = clamp(panY, -maxY, maxY);
  };

  const applyZoomTransform = () => {
    if (zoomScale <= 1.01) {
      zoomScale = 1;
      panX = 0;
      panY = 0;
      frame.style.transform = '';
      frame.classList.remove('is-zoomed');
      zoomPill.hidden = true;
      return;
    }
    clampPan();
    frame.style.transform = `translate3d(${panX.toFixed(1)}px, ${panY.toFixed(1)}px, 0) scale(${zoomScale.toFixed(3)})`;
    frame.classList.add('is-zoomed');
    zoomPill.textContent = `${zoomScale.toFixed(1)}× · Reset`;
    zoomPill.hidden = false;
  };

  const setZoom = (nextScale: number, focusClientX?: number, focusClientY?: number) => {
    const clamped = clamp(nextScale, 1, 5);
    if (focusClientX !== undefined && focusClientY !== undefined && Math.abs(clamped - zoomScale) > 0.001) {
      const frameRect = frame.getBoundingClientRect();
      const cx = frameRect.left + frameRect.width / 2 - panX;
      const cy = frameRect.top + frameRect.height / 2 - panY;
      const ratio = clamped / zoomScale;
      panX = (focusClientX - cx) - ((focusClientX - cx) - panX) * ratio;
      panY = (focusClientY - cy) - ((focusClientY - cy) - panY) * ratio;
    }
    zoomScale = clamped;
    applyZoomTransform();
  };

  const resetZoom = () => {
    zoomScale = 1;
    panX = 0;
    panY = 0;
    applyZoomTransform();
  };

  zoomPill.addEventListener('click', (e) => {
    e.stopPropagation();
    resetZoom();
  });

  const drawHistogram = (hist: HistogramData) => {
    const ctx = histWrap.getContext('2d');
    if (!ctx) return;
    const w = histWrap.width;
    const h = histWrap.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(8, 8, 12, 0.72)';
    ctx.fillRect(0, 0, w, h);

    const drawCh = (arr: Uint32Array, color: string) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let i = 0; i < 64; i++) {
        const x = (i / 63) * w;
        const y = h - Math.min(1, arr[i] / hist.max) * (h - 6);
        ctx.lineTo(x, y);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();
    };
    ctx.globalCompositeOperation = 'screen';
    drawCh(hist.r, 'rgba(235, 85, 80, 0.65)');
    drawCh(hist.g, 'rgba(85, 210, 115, 0.65)');
    drawCh(hist.b, 'rgba(95, 160, 250, 0.65)');
    ctx.globalCompositeOperation = 'source-over';
  };

  const samplePixelsFrom = (src: HTMLCanvasElement | ImageBitmap, max = 128): Uint8ClampedArray | null => {
    const scale = Math.min(1, max / Math.max(src.width, src.height));
    const w = Math.max(1, Math.round(src.width * scale));
    const h = Math.max(1, Math.round(src.height * scale));
    if (!sampleCanvas) {
      sampleCanvas = document.createElement('canvas');
      sampleCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });
    }
    if (!sampleCtx) return null;
    if (sampleCanvas.width !== w || sampleCanvas.height !== h) {
      sampleCanvas.width = w;
      sampleCanvas.height = h;
    }
    sampleCtx.drawImage(src, 0, 0, w, h);
    return sampleCtx.getImageData(0, 0, w, h).data;
  };

  const sampleAndDispatchRgbHist = (sig: string) => {
    const px = samplePixelsFrom(editedCanvas, 96);
    if (!px) return;
    cachedRgbHist = computeRgbHistogram(px);
    cachedRgbHistSig = sig;
    lastRgbHistAt = performance.now();
    if (lastState.showHistogram) drawHistogram(cachedRgbHist);
    cb.onRgbHistogram?.(cachedRgbHist);
  };

  const updateOriginalCanvas = () => {
    if (!source) return;
    const edits = cb.getEdits();
    const { rotation, flipX, flipY, rect } = edits.crop;
    const straighten = edits.crop.straighten ?? 0;
    const useCrop = !lastState.isCropMode;
    const sig = `${source.width}x${source.height}|${rotation}|${straighten.toFixed(2)}|${flipX}|${flipY}|${useCrop ? `${rect.x.toFixed(4)},${rect.y.toFixed(4)},${rect.width.toFixed(4)},${rect.height.toFixed(4)}` : 'full'}`;
    if (sig === cachedOrigSig && origCanvas.width > 0) return;

    const rot90 = rotation === 90 || rotation === 270;
    const ow = rot90 ? source.height : source.width;
    const oh = rot90 ? source.width : source.height;
    const cx = useCrop ? Math.round(rect.x * ow) : 0;
    const cy = useCrop ? Math.round(rect.y * oh) : 0;
    const cw = useCrop ? Math.max(1, Math.round(rect.width * ow)) : ow;
    const ch = useCrop ? Math.max(1, Math.round(rect.height * oh)) : oh;

    const orient = document.createElement('canvas');
    orient.width = ow;
    orient.height = oh;
    const octx = orient.getContext('2d');
    if (octx) {
      octx.translate(ow / 2, oh / 2);
      if (Math.abs(straighten) > 1e-4) {
        const sc = inscribedRotateScale(ow, oh, straighten);
        octx.scale(sc, sc);
        octx.rotate((straighten * Math.PI) / 180);
      }
      octx.rotate((rotation * Math.PI) / 180);
      octx.scale(flipX ? -1 : 1, flipY ? -1 : 1);
      octx.drawImage(source, -source.width / 2, -source.height / 2);
    }
    origCanvas.width = cw;
    origCanvas.height = ch;
    origCanvas.getContext('2d')?.drawImage(orient, cx, cy, cw, ch, 0, 0, cw, ch);
    cachedOrigSig = sig;
  };

  const syncCompareVisual = () => {
    const forceOrig = holdingOrig || peekingOrig || lastState.showOriginal;
    zoomPill.style.visibility = forceOrig ? 'hidden' : '';
    spotHintPill.hidden = !lastState.fixSpotHint || forceOrig;
    if (forceOrig) {
      updateOriginalCanvas();
      origCanvas.hidden = false;
      origCanvas.style.clipPath = 'none';
      splitLine.hidden = true;
      origPill.hidden = false;
      return;
    }
    origPill.hidden = true;
    const showSplit = lastState.splitCompare && !lastState.isCropMode;
    origCanvas.hidden = !showSplit;
    splitLine.hidden = !showSplit;
    if (showSplit) {
      updateOriginalCanvas();
      const pct = splitPos * 100;
      origCanvas.style.clipPath = `inset(0 ${100 - pct}% 0 0)`;
      splitLine.style.left = `${pct}%`;
    }
  };

  const cancelHoldOriginal = () => {
    clearTimeout(holdTimer);
    holdTimer = 0;
    if (holdingOrig) {
      holdingOrig = false;
      syncCompareVisual();
    }
  };

  const sampleColorFromEdited = (nx: number, ny: number) => {
    const tmp = document.createElement('canvas');
    tmp.width = 1;
    tmp.height = 1;
    const ctx = tmp.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(
      editedCanvas,
      clamp(Math.floor(nx * editedCanvas.width), 0, Math.max(0, editedCanvas.width - 1)),
      clamp(Math.floor(ny * editedCanvas.height), 0, Math.max(0, editedCanvas.height - 1)),
      1,
      1,
      0,
      0,
      1,
      1,
    );
    const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
    const [h, s, l] = rgbToHsl(r, g, b);
    cb.onPickColorAt?.({ hue: Math.round(h), sat: s, lum: l, hex: hslToHex(h, s, l), x: nx, y: ny });
  };

  let activeCropDrag: {
    handle: DragHandle;
    startX: number;
    startY: number;
    startRect: CropRect;
    ow: number;
    oh: number;
    boxEl: HTMLElement;
    dirty: boolean;
  } | null = null;
  let activeMaskDrag: {
    maskId: string;
    mode: 'center' | 'radius' | 'linear-end';
    origRX: number;
    origRY: number;
    grabDX: number;
    grabDY: number;
    startClientX: number;
    startClientY: number;
    moved: boolean;
    ringEl: HTMLElement;
    centerEl: HTMLElement;
    edgeEl: HTMLElement | null;
    pillEl: HTMLElement | null;
  } | null = null;
  let paintingBrush = false;

  const positionRadialEdgeAndPill = (
    m: MaskLayer,
    x: number,
    y: number,
    rx: number,
    ry: number,
    edgeEl: HTMLElement | null,
    pillEl: HTMLElement | null,
  ) => {
    if (edgeEl) {
      edgeEl.style.left = `${clamp(x + Math.cos(SE_ANGLE) * rx, 0.02, 0.98) * 100}%`;
      edgeEl.style.top = `${clamp(y + Math.sin(SE_ANGLE) * ry, 0.02, 0.98) * 100}%`;
    }
    if (pillEl && m.type === 'radial') {
      pillEl.style.left = `${x * 100}%`;
      pillEl.style.top = `${clamp(y + ry + 0.025, 0.06, 0.96) * 100}%`;
    }
  };

  const renderOverlays = () => {
    if (activeMaskDrag || activeCropDrag) return;
    overlay.innerHTML = '';
    const edits = cb.getEdits();
    overlay.classList.toggle('is-interactive', isOverlayInteractive());
    overlay.classList.toggle('is-crosshair', lastState.isRetouchMode);

    if (lastState.isCropMode && source) {
      const r = edits.crop.rect;
      const box = document.createElement('div');
      box.className = 'oms-crop-box';
      box.style.left = `${r.x * 100}%`;
      box.style.top = `${r.y * 100}%`;
      box.style.width = `${r.width * 100}%`;
      box.style.height = `${r.height * 100}%`;

      if (edits.crop.grid === 'thirds' || edits.crop.grid === 'golden') {
        const p = edits.crop.grid === 'golden' ? [38.2, 61.8] : [33.33, 66.67];
        box.innerHTML += `<span class="oms-grid-v" style="left:${p[0]}%"></span><span class="oms-grid-v" style="left:${p[1]}%"></span><span class="oms-grid-h" style="top:${p[0]}%"></span><span class="oms-grid-h" style="top:${p[1]}%"></span>`;
      } else if (edits.crop.grid === 'center') {
        box.innerHTML += `<span class="oms-grid-v" style="left:50%"></span><span class="oms-grid-h" style="top:50%"></span>`;
      }

      const handles: DragHandle[] = ['nw', 'ne', 'sw', 'se', 'n', 's', 'e', 'w'];
      for (const h of handles) {
        const hd = document.createElement('span');
        hd.className = `oms-crop-h is-${h}`;
        hd.dataset.handle = h;
        box.appendChild(hd);
      }
      box.dataset.handle = 'move';
      overlay.appendChild(box);
    }

    if (lastState.isMaskMode) {
      for (const m of edits.masks) {
        if (m.id === lastState.selectedMaskId) continue;
        if (m.type !== 'radial' && m.type !== 'linear') continue;
        if (m.type === 'radial') {
          const inRing = document.createElement('div');
          inRing.className = 'oms-mask-inactive-ring oms-fade-on-scrub';
          inRing.style.left = `${m.x * 100}%`;
          inRing.style.top = `${m.y * 100}%`;
          inRing.style.width = `${m.radiusX * 200}%`;
          inRing.style.height = `${m.radiusY * 200}%`;
          overlay.appendChild(inRing);
        }
        const dot = document.createElement('button');
        dot.type = 'button';
        dot.className = 'oms-mask-inactive-dot oms-fade-on-scrub';
        dot.dataset.maskSelect = m.id;
        dot.setAttribute('aria-label', `Select ${m.name}`);
        dot.style.left = `${m.x * 100}%`;
        dot.style.top = `${m.y * 100}%`;
        dot.innerHTML = '<span class="oms-mask-inactive-core"></span>';
        overlay.appendChild(dot);
      }

      if (lastState.selectedMaskId) {
        const m = edits.masks.find((x) => x.id === lastState.selectedMaskId);
        if (m && (m.type === 'radial' || m.type === 'linear')) {
          const ring = document.createElement('div');
          ring.className = `oms-mask-pin${m.type === 'radial' ? ' is-radial' : ' is-linear'}`;
          ring.style.left = `${m.x * 100}%`;
          ring.style.top = `${m.y * 100}%`;
          if (m.type === 'radial') {
            ring.style.width = `${m.radiusX * 200}%`;
            ring.style.height = `${m.radiusY * 200}%`;
          } else {
            ring.style.transform = `translate(-50%, -50%) rotate(${m.angle - 90}deg)`;
          }

          const centerBtn = document.createElement('button');
          centerBtn.type = 'button';
          centerBtn.className = 'oms-mask-handle is-center';
          centerBtn.dataset.maskHandle = 'center';
          centerBtn.setAttribute('aria-label', m.type === 'radial' ? 'Move spot center' : 'Move gradient center');
          centerBtn.style.left = `${m.x * 100}%`;
          centerBtn.style.top = `${m.y * 100}%`;
          centerBtn.innerHTML = '<span class="oms-mask-center-core"></span>';

          const edgeBtn = document.createElement('button');
          edgeBtn.type = 'button';
          if (m.type === 'radial') {
            edgeBtn.className = 'oms-mask-handle is-radius';
            edgeBtn.dataset.maskHandle = 'radius';
            edgeBtn.setAttribute('aria-label', 'Resize radial spot');
          } else {
            const rad = (m.angle * Math.PI) / 180;
            edgeBtn.className = 'oms-mask-handle is-linear-end';
            edgeBtn.dataset.maskHandle = 'linear-end';
            edgeBtn.setAttribute('aria-label', 'Adjust gradient angle and span');
            edgeBtn.style.left = `${clamp(m.x + Math.cos(rad) * m.radiusX, 0.02, 0.98) * 100}%`;
            edgeBtn.style.top = `${clamp(m.y + Math.sin(rad) * m.radiusX, 0.02, 0.98) * 100}%`;
          }

          let pill: HTMLElement | null = null;
          if (lastState.spotReadoutLabel) {
            pill = document.createElement('span');
            pill.className = 'oms-spot-pill oms-fade-on-scrub tabular-nums';
            pill.textContent = lastState.spotReadoutLabel;
            if (m.type === 'linear') {
              pill.style.left = `${m.x * 100}%`;
              pill.style.top = `${clamp(m.y + 0.08, 0.06, 0.95) * 100}%`;
            }
          }
          if (m.type === 'radial') positionRadialEdgeAndPill(m, m.x, m.y, m.radiusX, m.radiusY, edgeBtn, pill);

          overlay.append(ring, centerBtn, edgeBtn);
          if (pill) overlay.appendChild(pill);
        }
      }
    }

    if (lastState.isRetouchMode) {
      for (const sp of edits.healSpots) {
        const ring = document.createElement('span');
        ring.className = 'oms-heal-ring';
        ring.style.left = `${sp.x * 100}%`;
        ring.style.top = `${sp.y * 100}%`;
        const pct = sp.radius * 200;
        ring.style.width = `${pct}%`;
        ring.style.paddingTop = `${pct}%`;
        overlay.appendChild(ring);
      }
    }

    if (lastState.colorSampleMarker && lastState.directColorPick) {
      const mk = lastState.colorSampleMarker;
      const wrap = document.createElement('div');
      wrap.className = 'oms-color-dot-marker oms-fade-on-scrub';
      wrap.style.left = `${clamp(mk.x, 0.04, 0.96) * 100}%`;
      wrap.style.top = `${clamp(mk.y, 0.06, 0.94) * 100}%`;
      const pill = document.createElement('span');
      pill.className = 'oms-color-dot-pill tabular-nums';
      pill.textContent = mk.label;
      const dot = document.createElement('span');
      dot.className = 'oms-color-dot-circle';
      dot.style.background = mk.hex;
      wrap.append(pill, dot);
      overlay.appendChild(wrap);
    }
  };

  overlay.addEventListener('pointerdown', (e) => {
    const target = e.target as HTMLElement;
    const fr = overlay.getBoundingClientRect();
    const hasRect = fr.width > 0 && fr.height > 0;
    const nx = hasRect ? clamp((e.clientX - fr.left) / fr.width, 0, 1) : 0.5;
    const ny = hasRect ? clamp((e.clientY - fr.top) / fr.height, 0, 1) : 0.5;

    const maskBtn = target.closest<HTMLElement>('[data-mask-handle]');
    if (maskBtn && lastState.isMaskMode && lastState.selectedMaskId) {
      const m = cb.getEdits().masks.find((x) => x.id === lastState.selectedMaskId);
      const ringEl = overlay.querySelector<HTMLElement>('.oms-mask-pin');
      const centerEl = overlay.querySelector<HTMLElement>('.oms-mask-handle.is-center');
      const edgeEl = overlay.querySelector<HTMLElement>('.oms-mask-handle.is-radius, .oms-mask-handle.is-linear-end');
      const pillEl = overlay.querySelector<HTMLElement>('.oms-spot-pill');
      if (m && ringEl && centerEl) {
        const mode = maskBtn.dataset.maskHandle as 'center' | 'radius' | 'linear-end';
        activeMaskDrag = {
          maskId: m.id,
          mode,
          origRX: m.radiusX,
          origRY: m.radiusY,
          grabDX: mode === 'center' && hasRect ? m.x - nx : 0,
          grabDY: mode === 'center' && hasRect ? m.y - ny : 0,
          startClientX: e.clientX,
          startClientY: e.clientY,
          moved: false,
          ringEl,
          centerEl,
          edgeEl,
          pillEl,
        };
        overlay.setPointerCapture(e.pointerId);
        e.stopPropagation();
        e.preventDefault();
        return;
      }
    }

    const selDot = target.closest<HTMLElement>('[data-mask-select]');
    if (selDot && lastState.isMaskMode) {
      const id = selDot.dataset.maskSelect!;
      cb.onSelectMask?.(id);
      e.stopPropagation();
      e.preventDefault();
      return;
    }

    const cropBox = target.closest<HTMLElement>('.oms-crop-box');
    if (cropBox && lastState.isCropMode && source) {
      const handleEl = target.closest<HTMLElement>('[data-handle]');
      const edits = cb.getEdits();
      const { width: ow, height: oh } = getOrientedDimensions(source.width, source.height, edits.crop.rotation);
      activeCropDrag = {
        handle: (handleEl?.dataset.handle as DragHandle) || 'move',
        startX: e.clientX,
        startY: e.clientY,
        startRect: { ...edits.crop.rect },
        ow,
        oh,
        boxEl: cropBox,
        dirty: false,
      };
      overlay.setPointerCapture(e.pointerId);
      e.stopPropagation();
      e.preventDefault();
      return;
    }

    if (!hasRect) return;

    if (lastState.isRetouchMode) {
      const radius = clamp(lastState.healSize / 800, 0.012, 0.08);
      const srcOffset = Math.min(0.12, radius * 2.4);
      const srcX = nx + srcOffset < 0.96 ? nx + srcOffset : nx - srcOffset;
      const srcY = clamp(ny - radius * 0.5, 0.04, 0.96);
      cb.onAddHealSpot({
        id: `h-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        x: nx,
        y: ny,
        radius,
        srcX,
        srcY,
        feather: lastState.healFeather,
      });
      return;
    }

    if (lastState.isMaskMode) {
      const edits = cb.getEdits();
      const activeMask = lastState.selectedMaskId
        ? edits.masks.find((x) => x.id === lastState.selectedMaskId)
        : undefined;
      if (activeMask?.type === 'brush') {
        paintingBrush = true;
        overlay.setPointerCapture(e.pointerId);
        const r = clamp(activeMask.brushSize / 700, 0.02, 0.16);
        cb.onUpdateMask(activeMask.id, { strokes: [...(activeMask.strokes || []), { x: nx, y: ny, r }] }, false);
        return;
      }

      const hitInactive = hitTestMaskAtPoint(nx, ny, fr.width, fr.height, edits.masks, lastState.selectedMaskId);
      if (hitInactive) {
        cb.onSelectMask?.(hitInactive.id);
        e.stopPropagation();
        e.preventDefault();
        return;
      }

      if (activeMask && activeMask.type === 'radial') {
        const ellip = Math.hypot(
          (nx - activeMask.x) / Math.max(0.01, activeMask.radiusX),
          (ny - activeMask.y) / Math.max(0.01, activeMask.radiusY),
        );
        if (ellip <= 1.0) {
          const ringEl = overlay.querySelector<HTMLElement>('.oms-mask-pin');
          const centerEl = overlay.querySelector<HTMLElement>('.oms-mask-handle.is-center');
          const edgeEl = overlay.querySelector<HTMLElement>('.oms-mask-handle.is-radius, .oms-mask-handle.is-linear-end');
          const pillEl = overlay.querySelector<HTMLElement>('.oms-spot-pill');
          if (ringEl && centerEl) {
            activeMaskDrag = {
              maskId: activeMask.id,
              mode: 'center',
              origRX: activeMask.radiusX,
              origRY: activeMask.radiusY,
              grabDX: activeMask.x - nx,
              grabDY: activeMask.y - ny,
              startClientX: e.clientX,
              startClientY: e.clientY,
              moved: false,
              ringEl,
              centerEl,
              edgeEl,
              pillEl,
            };
            overlay.setPointerCapture(e.pointerId);
            e.stopPropagation();
            e.preventDefault();
            return;
          }
        }
      }
    }
  });

  overlay.addEventListener('pointermove', (e) => {
    const fr = overlay.getBoundingClientRect();
    if (fr.width <= 0 || fr.height <= 0) return;

    if (activeMaskDrag) {
      const drag = activeMaskDrag;
      const m = cb.getEdits().masks.find((x) => x.id === drag.maskId);
      if (!m) return;
      if (!drag.moved && Math.hypot(e.clientX - drag.startClientX, e.clientY - drag.startClientY) <= 3) return;
      drag.moved = true;
      const nx = clamp((e.clientX - fr.left) / fr.width, 0, 1);
      const ny = clamp((e.clientY - fr.top) / fr.height, 0, 1);
      if (drag.mode === 'center') {
        const x = clamp(nx + drag.grabDX, 0.02, 0.98);
        const y = clamp(ny + drag.grabDY, 0.02, 0.98);
        drag.ringEl.style.left = `${x * 100}%`;
        drag.ringEl.style.top = `${y * 100}%`;
        drag.centerEl.style.left = `${x * 100}%`;
        drag.centerEl.style.top = `${y * 100}%`;
        if (m.type === 'radial') {
          positionRadialEdgeAndPill(m, x, y, m.radiusX, m.radiusY, drag.edgeEl, drag.pillEl);
        } else {
          if (drag.edgeEl) {
            const rad = (m.angle * Math.PI) / 180;
            drag.edgeEl.style.left = `${clamp(x + Math.cos(rad) * m.radiusX, 0.02, 0.98) * 100}%`;
            drag.edgeEl.style.top = `${clamp(y + Math.sin(rad) * m.radiusX, 0.02, 0.98) * 100}%`;
          }
          if (drag.pillEl) {
            drag.pillEl.style.left = `${x * 100}%`;
            drag.pillEl.style.top = `${clamp(y + 0.08, 0.06, 0.95) * 100}%`;
          }
        }
        cb.onUpdateMask(m.id, { x, y }, false);
      } else if (drag.mode === 'radius') {
        // Keep radial spot visually circular across rectangular aspect ratios!
        const rPx = Math.hypot((nx - m.x) * fr.width, (ny - m.y) * fr.height);
        const nextRX = clamp(rPx / fr.width, 0.06, 0.85);
        const nextRY = clamp(rPx / fr.height, 0.06, 0.85);
        drag.ringEl.style.width = `${nextRX * 200}%`;
        drag.ringEl.style.height = `${nextRY * 200}%`;
        positionRadialEdgeAndPill(m, m.x, m.y, nextRX, nextRY, drag.edgeEl, drag.pillEl);
        cb.onUpdateMask(m.id, { radiusX: nextRX, radiusY: nextRY }, false);
      } else if (drag.mode === 'linear-end') {
        const angle = Math.round((Math.atan2(ny - m.y, nx - m.x) * 180) / Math.PI);
        const radiusX = clamp(Math.hypot(nx - m.x, ny - m.y), 0.06, 0.85);
        drag.ringEl.style.transform = `translate(-50%, -50%) rotate(${angle - 90}deg)`;
        if (drag.edgeEl) {
          const rad = (angle * Math.PI) / 180;
          drag.edgeEl.style.left = `${clamp(m.x + Math.cos(rad) * radiusX, 0.02, 0.98) * 100}%`;
          drag.edgeEl.style.top = `${clamp(m.y + Math.sin(rad) * radiusX, 0.02, 0.98) * 100}%`;
        }
        cb.onUpdateMask(m.id, { angle, radiusX }, false);
      }
      return;
    }

    if (activeCropDrag) {
      const drag = activeCropDrag;
      const dx = (e.clientX - drag.startX) / fr.width;
      const dy = (e.clientY - drag.startY) / fr.height;
      let next: CropRect = { ...drag.startRect };
      if (drag.handle === 'move') {
        next.x = clamp(drag.startRect.x + dx, 0, 1 - drag.startRect.width);
        next.y = clamp(drag.startRect.y + dy, 0, 1 - drag.startRect.height);
      } else {
        if (drag.handle.includes('w')) {
          const nx = clamp(drag.startRect.x + dx, 0, drag.startRect.x + drag.startRect.width - 0.1);
          next.width = drag.startRect.x + drag.startRect.width - nx;
          next.x = nx;
        }
        if (drag.handle.includes('e')) {
          next.width = clamp(drag.startRect.width + dx, 0.1, 1 - drag.startRect.x);
        }
        if (drag.handle.includes('n')) {
          const ny = clamp(drag.startRect.y + dy, 0, drag.startRect.y + drag.startRect.height - 0.1);
          next.height = drag.startRect.y + drag.startRect.height - ny;
          next.y = ny;
        }
        if (drag.handle.includes('s')) {
          next.height = clamp(drag.startRect.height + dy, 0.1, 1 - drag.startRect.y);
        }
        const c = cb.getEdits().crop;
        const ar = getAspectRatioValue(c.aspectRatio, c.orientation, drag.ow, drag.oh);
        if (ar) next = constrainCropRect(next, ar, drag.ow, drag.oh);
      }
      drag.dirty = true;
      drag.boxEl.style.left = `${next.x * 100}%`;
      drag.boxEl.style.top = `${next.y * 100}%`;
      drag.boxEl.style.width = `${next.width * 100}%`;
      drag.boxEl.style.height = `${next.height * 100}%`;
      cb.onCropRectChange(next);
      return;
    }

    if (!paintingBrush || !lastState.selectedMaskId) return;
    const m = cb.getEdits().masks.find((x) => x.id === lastState.selectedMaskId);
    if (!m || m.type !== 'brush') return;
    const nx = clamp((e.clientX - fr.left) / fr.width, 0, 1);
    const ny = clamp((e.clientY - fr.top) / fr.height, 0, 1);
    const r = clamp(m.brushSize / 700, 0.02, 0.16);
    const prev = m.strokes || [];
    const last = prev[prev.length - 1];
    if (last && Math.hypot(nx - last.x, ny - last.y) < r * 0.3) return;
    cb.onUpdateMask(m.id, { strokes: [...prev, { x: nx, y: ny, r }] }, false);
  });

  const endOverlayDrag = () => {
    if (activeMaskDrag) {
      const drag = activeMaskDrag;
      const m = cb.getEdits().masks.find((x) => x.id === drag.maskId);
      activeMaskDrag = null;
      if (m && drag.moved) {
        const patch: Partial<MaskLayer> =
          drag.mode === 'center'
            ? { x: m.x, y: m.y }
            : drag.mode === 'radius'
              ? { radiusX: m.radiusX, radiusY: m.radiusY }
              : { angle: m.angle, radiusX: m.radiusX };
        cb.onUpdateMask(m.id, patch, true);
      }
      renderOverlays();
      return;
    }
    if (activeCropDrag) {
      const wasDirty = activeCropDrag.dirty;
      activeCropDrag = null;
      if (wasDirty) cb.onCropCommit?.();
      renderOverlays();
      return;
    }
    if (!paintingBrush || !lastState.selectedMaskId) return;
    paintingBrush = false;
    const m = cb.getEdits().masks.find((x) => x.id === lastState.selectedMaskId);
    if (m) cb.onUpdateMask(m.id, { strokes: m.strokes }, true);
  };
  overlay.addEventListener('pointerup', endOverlayDrag);
  overlay.addEventListener('pointercancel', endOverlayDrag);

  // Split compare divider drag
  let dragSplit = false;
  splitLine.addEventListener('pointerdown', (e) => {
    dragSplit = true;
    splitLine.setPointerCapture(e.pointerId);
    e.stopPropagation();
    e.preventDefault();
  });
  splitLine.addEventListener('pointermove', (e) => {
    if (!dragSplit) return;
    const r = frame.getBoundingClientRect();
    if (r.width <= 0) return;
    splitPos = clamp((e.clientX - r.left) / r.width, 0.05, 0.95);
    syncCompareVisual();
  });
  splitLine.addEventListener('pointerup', () => (dragSplit = false));
  splitLine.addEventListener('pointercancel', () => (dragSplit = false));

  // Multi-touch Pinch-to-Zoom, Pan, Press-and-Hold Original (>=180ms), AND quick tap for Spot / Colour pick!
  const pointers = new Map<number, { x: number; y: number }>();
  let pinchStartDist = 0;
  let pinchStartScale = 1;
  let pinchStartMid = { x: 0, y: 0 };
  let pinchStartPan = { x: 0, y: 0 };
  let panStartPt = { x: 0, y: 0 };
  let panStartOffset = { x: 0, y: 0 };
  let singleDownPt: { x: number; y: number; ts: number } | null = null;
  let lastTapTs = 0;
  let lastTouchZoomTs = 0;

  el.addEventListener('contextmenu', (e) => e.preventDefault());

  el.addEventListener('pointerdown', (e) => {
    if ((e.target as HTMLElement).closest('button, .oms-split-line, .oms-crop-box, .oms-mask-pin, .oms-mask-inactive-dot')) return;
    if (isOverlayInteractive()) return;

    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointers.size === 2) {
      cancelHoldOriginal();
      const [p1, p2] = Array.from(pointers.values());
      pinchStartDist = Math.max(10, Math.hypot(p2.x - p1.x, p2.y - p1.y));
      pinchStartScale = zoomScale;
      pinchStartMid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
      pinchStartPan = { x: panX, y: panY };
      return;
    }

    if (pointers.size === 1 && (e.target === editedCanvas || e.target === frame || e.target === el)) {
      singleDownPt = { x: e.clientX, y: e.clientY, ts: Date.now() };
      panStartPt = { x: e.clientX, y: e.clientY };
      panStartOffset = { x: panX, y: panY };

      if (!lastState.splitCompare && (e.target === editedCanvas || e.target === frame)) {
        clearTimeout(holdTimer);
        holdTimer = window.setTimeout(() => {
          if (pointers.size === 1 && singleDownPt) {
            holdingOrig = true;
            syncCompareVisual();
          }
        }, 180);
      }
    }
  });

  el.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointers.size === 2) {
      cancelHoldOriginal();
      const [p1, p2] = Array.from(pointers.values());
      const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      const mid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
      zoomScale = clamp(pinchStartScale * (dist / pinchStartDist), 1, 5);
      panX = pinchStartPan.x + (mid.x - pinchStartMid.x);
      panY = pinchStartPan.y + (mid.y - pinchStartMid.y);
      applyZoomTransform();
      return;
    }

    if (pointers.size === 1 && singleDownPt) {
      const dist = Math.hypot(e.clientX - singleDownPt.x, e.clientY - singleDownPt.y);
      if (dist > 6) {
        cancelHoldOriginal();
        if (zoomScale > 1.02) {
          panX = panStartOffset.x + (e.clientX - panStartPt.x);
          panY = panStartOffset.y + (e.clientY - panStartPt.y);
          applyZoomTransform();
        }
      }
    }
  });

  const onPointerRelease = (e: PointerEvent) => {
    const hadOne = pointers.size === 1;
    const down = singleDownPt;
    const wasHolding = holdingOrig;
    const elapsed = down ? Date.now() - down.ts : 9999;
    const wasTap =
      hadOne &&
      down !== null &&
      !wasHolding &&
      elapsed < 220 &&
      Math.hypot(e.clientX - down.x, e.clientY - down.y) <= 6;
    pointers.delete(e.pointerId);
    cancelHoldOriginal();
    if (pointers.size === 0) singleDownPt = null;

    if (wasTap && (e.target === editedCanvas || e.target === frame) && zoomScale <= 1.05) {
      const fr = frame.getBoundingClientRect();
      if (fr.width > 0 && fr.height > 0) {
        const nx = clamp((e.clientX - fr.left) / fr.width, 0, 1);
        const ny = clamp((e.clientY - fr.top) / fr.height, 0, 1);
        if (lastState.directColorPick && source) {
          sampleColorFromEdited(nx, ny);
          return;
        }
        if (lastState.tapToCreateSpot && source) {
          cb.onTapCreateSpot?.(nx, ny);
          return;
        }
        if (lastState.pickExistingSpot && source) {
          const hit = hitTestMaskAtPoint(nx, ny, fr.width, fr.height, cb.getEdits().masks, null);
          if (hit) {
            cb.onSelectMask?.(hit.id);
            return;
          }
        }
      }
    }

    if (wasTap && e.pointerType === 'touch' && !lastState.tapToCreateSpot && !lastState.pickExistingSpot && !lastState.directColorPick && (e.target === editedCanvas || e.target === frame)) {
      const now = Date.now();
      if (now - lastTapTs < 280) {
        lastTapTs = 0;
        lastTouchZoomTs = now;
        if (zoomScale > 1.05) resetZoom();
        else setZoom(2.5, e.clientX, e.clientY);
      } else {
        lastTapTs = now;
      }
    }
  };

  el.addEventListener('pointerup', onPointerRelease);
  el.addEventListener('pointercancel', onPointerRelease);
  el.addEventListener('pointerleave', () => {
    if (pointers.size <= 1) cancelHoldOriginal();
  });

  // Desktop double-click toggles 1x <-> 2.5x zoom (when not in Spot/Colour tap modes)
  frame.addEventListener('dblclick', (e) => {
    if (Date.now() - lastTouchZoomTs < 450) return;
    if (isOverlayInteractive() || lastState.tapToCreateSpot || lastState.directColorPick || (e.target as HTMLElement).closest('.oms-split-line, .oms-crop-box, .oms-mask-pin')) return;
    if (zoomScale > 1.05) resetZoom();
    else setZoom(2.5, e.clientX, e.clientY);
  });

  el.addEventListener(
    'wheel',
    (e) => {
      if (!(e.ctrlKey || e.metaKey) || lastState.isCropMode) return;
      e.preventDefault();
      const factor = Math.exp(-e.deltaY * 0.008);
      setZoom(zoomScale * factor, e.clientX, e.clientY);
    },
    { passive: false },
  );

  const render = async (state: PhotoCanvasState) => {
    const enteringCrop = state.isCropMode && !lastState.isCropMode;
    lastState = state;
    if (enteringCrop) resetZoom();
    syncCompareVisual();
    renderOverlays();
    if (!source) return;
    const seq = ++renderSeq;
    const edits = cb.getEdits();
    const maskIdx = state.selectedMaskId ? edits.masks.findIndex((m) => m.id === state.selectedMaskId) : -1;
    const showOverlay = state.isMaskMode && state.showMaskOverlay && maskIdx >= 0;
    const userSig = cb.getUserLooks().map((l) => l.id).join(',');
    const renderSig = `${source.width}x${source.height}|${state.isCropMode}|${state.showOriginal}|${state.coarseHsl}|${maskIdx}|${showOverlay}|${userSig}|${JSON.stringify(edits)}`;

    if (renderSig !== lastRenderSig) {
      const dims = await engine.render(editedCanvas, source, edits, cb.getUserLooks(), {
        isCropMode: state.isCropMode,
        showOriginal: state.showOriginal,
        coarseHsl: state.coarseHsl,
        previewMaskIndex: maskIdx >= 0 ? maskIdx : -1,
        showMaskOverlay: showOverlay,
      });
      if (seq !== renderSeq) return;
      outDims = dims;
      lastRenderSig = renderSig;
    }

    updateOriginalCanvas();
    syncCompareVisual();
    renderOverlays();

    histWrap.hidden = !state.showHistogram;
    const wantRgbHist = Boolean(state.showHistogram || state.needRgbHistogram);
    if (wantRgbHist) {
      if (cachedRgbHistSig === lastRenderSig && cachedRgbHist) {
        if (state.showHistogram) drawHistogram(cachedRgbHist);
        cb.onRgbHistogram?.(cachedRgbHist);
      } else {
        if (rgbHistTimer) {
          clearTimeout(rgbHistTimer);
          rgbHistTimer = 0;
        }
        const elapsed = performance.now() - lastRgbHistAt;
        if (!cachedRgbHist || elapsed >= 90) {
          sampleAndDispatchRgbHist(lastRenderSig);
        } else {
          const targetSig = lastRenderSig;
          rgbHistTimer = window.setTimeout(() => {
            rgbHistTimer = 0;
            if (!source || lastRenderSig !== targetSig) return;
            if (!lastState.showHistogram && !lastState.needRgbHistogram) return;
            sampleAndDispatchRgbHist(targetSig);
          }, Math.max(20, 110 - elapsed));
        }
      }
    } else if (rgbHistTimer) {
      clearTimeout(rgbHistTimer);
      rgbHistTimer = 0;
    }

    const srcSig = `${source.width}x${source.height}`;
    if (srcSig !== cachedSourceSig) {
      const px = samplePixelsFrom(source, 96);
      if (px) {
        cachedHueHist = computeHueHistogram(px, 64);
        cachedLumaHist = computeLumaHist64(px);
        cachedSourceSig = srcSig;
      }
    }
  };

  return {
    el,
    setSource(next) {
      source = next;
      cachedSourceSig = '';
      cachedOrigSig = '';
      lastRenderSig = '';
      if (rgbHistTimer) {
        clearTimeout(rgbHistTimer);
        rgbHistTimer = 0;
      }
      cachedRgbHist = null;
      cachedRgbHistSig = '';
      lastRgbHistAt = 0;
      resetZoom();
      engine.invalidateSource();
      const px = samplePixelsFrom(next, 96);
      if (px) {
        cachedHueHist = computeHueHistogram(px, 64);
        cachedLumaHist = computeLumaHist64(px);
      }
    },
    render,
    getHueHistogram: () => cachedHueHist,
    getLumaHistogram: () => cachedLumaHist,
    getRgbHistogram: () => cachedRgbHist,
    getOutputDimensions: () => outDims,
    getEditedCanvas: () => editedCanvas,
    zoomIn: () => setZoom(zoomScale * 1.35),
    zoomOut: () => setZoom(zoomScale / 1.35),
    resetZoom,
    setPeekOriginal(on: boolean) {
      if (peekingOrig === on) return;
      peekingOrig = on;
      syncCompareVisual();
    },
    setSpotReadout(label: string | null) {
      lastState = { ...lastState, spotReadoutLabel: label };
      const pill = overlay.querySelector<HTMLElement>('.oms-spot-pill');
      if (pill && label) pill.textContent = label;
    },
    setColorMarkerLabel(label: string) {
      if (lastState.colorSampleMarker) {
        lastState = { ...lastState, colorSampleMarker: { ...lastState.colorSampleMarker, label } };
      }
      const pill = overlay.querySelector<HTMLElement>('.oms-color-dot-pill');
      if (pill) pill.textContent = label;
    },
    syncFlags(flags: Partial<PhotoCanvasState>) {
      lastState = { ...lastState, ...flags };
      syncCompareVisual();
      renderOverlays();
    },
    isGpuBusy: () => engine.isGpuBusy(),
    clearOverlays() {
      activeMaskDrag = null;
      activeCropDrag = null;
      paintingBrush = false;
      overlay.innerHTML = '';
      overlay.classList.remove('is-interactive', 'is-crosshair');
    },
    dispose() {
      if (rgbHistTimer) {
        clearTimeout(rgbHistTimer);
        rgbHistTimer = 0;
      }
      cancelHoldOriginal();
      engine.dispose();
    },
  };
}
