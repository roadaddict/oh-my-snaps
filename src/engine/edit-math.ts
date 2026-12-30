import type {
  AspectRatioId,
  ColorCopyGrade,
  ColorWheels,
  CropOrientation,
  CropRect,
  CurveChannelId,
  EditState,
  FilmLook,
  HistogramData,
  HistoryEntry,
  HistoryState,
  HslAdjustments,
  HslChannelId,
  MaskLayer,
  PointColorAdjustment,
  ToneCurves,
} from './types.ts';

export const HSL_CHANNELS: readonly {
  id: HslChannelId;
  label: string;
  band: string;
  hex: string;
  hueDeg: number;
  defaultRange: number;
}[] = [
  { id: 'red', label: 'Red', band: 'Red', hex: '#D64B42', hueDeg: 4, defaultRange: 22 },
  { id: 'orange', label: 'Orange', band: 'Orange', hex: '#E07F3E', hueDeg: 23, defaultRange: 18 },
  { id: 'yellow', label: 'Yellow', band: 'Yellow', hex: '#E5BF45', hueDeg: 52, defaultRange: 24 },
  { id: 'green', label: 'Green', band: 'Green', hex: '#54B761', hueDeg: 125, defaultRange: 32 },
  { id: 'aqua', label: 'Aqua', band: 'Aqua', hex: '#3D9F93', hueDeg: 176, defaultRange: 24 },
  { id: 'blue', label: 'Blue', band: 'Blue', hex: '#4472C4', hueDeg: 218, defaultRange: 26 },
  { id: 'purple', label: 'Purple', band: 'Purple', hex: '#7F56B8', hueDeg: 274, defaultRange: 28 },
  { id: 'magenta', label: 'Magenta', band: 'Magenta', hex: '#B84D84', hueDeg: 325, defaultRange: 24 },
];

const HSL_HUE_BOUNDS: Record<HslChannelId, readonly [number, number]> = {
  red: [-19, 9],
  orange: [-9, 14],
  yellow: [-14, 36],
  green: [-36, 25],
  aqua: [-25, 21],
  blue: [-21, 28],
  purple: [-28, 25],
  magenta: [-25, 19],
};

export function hueToNearestChannel(hueDeg: number): HslChannelId {
  const norm = ((hueDeg % 360) + 360) % 360;
  let best: HslChannelId = 'red';
  let bestDist = 360;
  for (const ch of HSL_CHANNELS) {
    const d = angularHueDistance(norm, ch.hueDeg);
    if (d < bestDist) {
      bestDist = d;
      best = ch.id;
    }
  }
  return best;
}

export function clampHueToChannel(hueDeg: number, id: HslChannelId): number {
  const spec = HSL_CHANNELS.find((c) => c.id === id) ?? HSL_CHANNELS[0];
  const [lo, hi] = HSL_HUE_BOUNDS[id];
  const delta = ((((hueDeg - spec.hueDeg) % 360) + 540) % 360) - 180;
  const clamped = clamp(delta, lo, hi);
  return Math.round(((spec.hueDeg + clamped) % 360 + 360) % 360) % 360;
}

/**
 * Exact Voronoi midpoints between adjacent HSL_CHANNELS centers, unwrapped so Red (344.5°..13.5°)
 * stays contiguous in column 0 instead of splitting across the 0°/360° seam.
 */
export const HSL_BAND_EDGES: readonly number[] = [
  -15.5, 13.5, 37.5, 88.5, 150.5, 197.0, 246.0, 299.5, 344.5,
];

/**
 * Piecewise-linearly maps a hue degree [0..360) to normalized graph coordinate [0..1]
 * such that each band edge sits at k/8 and each channel center sits at (k + 0.5)/8.
 */
export function hueToGraphX(hueDeg: number): number {
  const origin = HSL_BAND_EDGES[0];
  const u = ((((hueDeg - origin) % 360) + 360) % 360) + origin;
  let i = HSL_CHANNELS.length - 1;
  for (let k = 0; k < HSL_CHANNELS.length; k++) {
    if (u < HSL_BAND_EDGES[k + 1]) {
      i = k;
      break;
    }
  }
  const lo = HSL_BAND_EDGES[i];
  const hi = HSL_BAND_EDGES[i + 1];
  const mid = HSL_CHANNELS[i].hueDeg;
  const local = u <= mid
    ? 0.5 * ((u - lo) / (mid - lo))
    : 0.5 + 0.5 * ((u - mid) / (hi - mid));
  return clamp((i + clamp(local, 0, 1)) / HSL_CHANNELS.length, 0, 1);
}

/** Exact inverse of hueToGraphX, returning a normalized hue degree in [0..360). */
export function graphXToHue(x: number): number {
  const cx = clamp(x, 0, 1 - 1e-9);
  const scaled = cx * HSL_CHANNELS.length;
  const i = Math.min(HSL_CHANNELS.length - 1, Math.floor(scaled));
  const local = scaled - i;
  const lo = HSL_BAND_EDGES[i];
  const hi = HSL_BAND_EDGES[i + 1];
  const mid = HSL_CHANNELS[i].hueDeg;
  const u = local <= 0.5
    ? lo + (local / 0.5) * (mid - lo)
    : mid + ((local - 0.5) / 0.5) * (hi - mid);
  return ((u % 360) + 360) % 360;
}

/** Maps a hue band arc (centerHue ± halfWidthDeg) to percentage spans in graph coordinates. */
export function getGraphHueSpans(centerHue: number, halfWidthDeg: number): { left: number; width: number }[] {
  if (halfWidthDeg <= 0) return [];
  if (halfWidthDeg >= 180) return [{ left: 0, width: 100 }];
  const x0 = hueToGraphX(centerHue - halfWidthDeg);
  const x1 = hueToGraphX(centerHue + halfWidthDeg);
  if (x0 <= x1) {
    return [{ left: x0 * 100, width: (x1 - x0) * 100 }];
  }
  return [
    { left: x0 * 100, width: (1 - x0) * 100 },
    { left: 0, width: x1 * 100 },
  ];
}

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

/**
 * Finger-friendly hit test for existing spot/mask adjustments.
 * Prefers direct hits (inside footprint or near center/handle) over generous near-rim fallbacks.
 */
export function hitTestMaskAtPoint(
  nx: number,
  ny: number,
  frameW: number,
  frameH: number,
  masks: readonly MaskLayer[],
  excludeMaskId?: string | null,
): MaskLayer | null {
  const w = Math.max(1, frameW);
  const h = Math.max(1, frameH);
  const maxDim = Math.max(w, h);
  let bestDirectMask: MaskLayer | null = null;
  let bestDirectScore = Infinity;
  let bestNearMask: MaskLayer | null = null;
  let bestNearScore = Infinity;

  for (const m of masks) {
    if (excludeMaskId && m.id === excludeMaskId) continue;

    if (m.type === 'radial') {
      const centerPx = Math.hypot((nx - m.x) * w, (ny - m.y) * h);
      const rx = Math.max(0.01, m.radiusX);
      const ry = Math.max(0.01, m.radiusY);
      const ellip = Math.hypot((nx - m.x) / rx, (ny - m.y) / ry);
      if (centerPx <= 32 || ellip <= 1.08) {
        if (centerPx < bestDirectScore) {
          bestDirectMask = m;
          bestDirectScore = centerPx;
        }
      } else {
        const edgeGapPx = Math.max(0, (ellip - 1) * Math.min(rx * w, ry * h));
        if (centerPx <= 48 || edgeGapPx <= 24) {
          const score = Math.min(centerPx, edgeGapPx + 12);
          if (score < bestNearScore) {
            bestNearMask = m;
            bestNearScore = score;
          }
        }
      }
    } else if (m.type === 'linear') {
      const centerPx = Math.hypot((nx - m.x) * w, (ny - m.y) * h);
      const rad = (m.angle * Math.PI) / 180;
      const ex = clamp(m.x + Math.cos(rad) * m.radiusX, 0.02, 0.98);
      const ey = clamp(m.y + Math.sin(rad) * m.radiusX, 0.02, 0.98);
      const endPx = Math.hypot((nx - ex) * w, (ny - ey) * h);
      const linePx = Math.abs((nx - m.x) * w * Math.cos(rad) + (ny - m.y) * h * Math.sin(rad));
      if (centerPx <= 36 || endPx <= 32 || linePx <= 22) {
        const score = Math.min(centerPx, endPx, linePx + 18);
        if (score < bestDirectScore) {
          bestDirectMask = m;
          bestDirectScore = score;
        }
      } else if (centerPx <= 48 && centerPx < bestNearScore) {
        bestNearMask = m;
        bestNearScore = centerPx;
      }
    } else if (m.type === 'brush') {
      let minBrushDist = Infinity;
      for (const s of m.strokes ?? []) {
        const d = Math.hypot((nx - s.x) * w, (ny - s.y) * h);
        if (d <= s.r * maxDim + 18 && d < minBrushDist) minBrushDist = d;
      }
      if (minBrushDist < bestDirectScore) {
        bestDirectMask = m;
        bestDirectScore = minBrushDist;
      }
    }
  }

  return bestDirectMask ?? bestNearMask;
}

export function createDefaultHsl(): HslAdjustments {
  return {
    red: { hue: 0, saturation: 0, luminance: 0 },
    orange: { hue: 0, saturation: 0, luminance: 0 },
    yellow: { hue: 0, saturation: 0, luminance: 0 },
    green: { hue: 0, saturation: 0, luminance: 0 },
    aqua: { hue: 0, saturation: 0, luminance: 0 },
    blue: { hue: 0, saturation: 0, luminance: 0 },
    purple: { hue: 0, saturation: 0, luminance: 0 },
    magenta: { hue: 0, saturation: 0, luminance: 0 },
  };
}

export function createDefaultPointColor(): PointColorAdjustment {
  return {
    active: false,
    targetHue: 23,
    targetSat: 0.55,
    targetLum: 0.55,
    hex: '#D87534',
    range: 30,
    hueShift: 0,
    satShift: 0,
    lumShift: 0,
  };
}

export function createDefaultCurves(): ToneCurves {
  return {
    rgb: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
    red: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
    green: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
    blue: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
  };
}

export function createDefaultWheels(): ColorWheels {
  return {
    lift: { x: 0, y: 0, luma: 0 },
    gamma: { x: 0, y: 0, luma: 0 },
    gain: { x: 0, y: 0, luma: 0 },
  };
}

export function createDefaultColorCopy(): ColorCopyGrade {
  return {
    active: false,
    sourceName: '',
    strength: 75,
    shadowShift: [0, 0, 0],
    midShift: [0, 0, 0],
    highlightShift: [0, 0, 0],
    contrastDelta: 0,
    saturationDelta: 0,
  };
}

export function createDefaultEditState(width = 3, height = 2): EditState {
  const orientation: CropOrientation = width >= height ? 'landscape' : 'portrait';
  return {
    lookId: 'original',
    lookStrength: 100,
    printMedium: 'auto',
    filmFormat: '35mm',
    pushPull: 0,
    filmDensity: 0,
    filmCompression: 0,
    halation: 0,
    bloom: 0,
    grain: 0,
    grainSize: 1.5,
    fade: 0,
    vignette: 0,
    lightLeak: 0,
    colorCopy: createDefaultColorCopy(),
    exposure: 0,
    contrast: 0,
    highlights: 0,
    shadows: 0,
    whites: 0,
    blacks: 0,
    temperature: 0,
    tint: 0,
    vibrance: 0,
    saturation: 0,
    skinTone: 0,
    clarity: 0,
    texture: 0,
    dehaze: 0,
    sharpen: 0,
    denoise: 0,
    curves: createDefaultCurves(),
    hsl: createDefaultHsl(),
    pointColor: createDefaultPointColor(),
    wheels: createDefaultWheels(),
    masks: [],
    healSpots: [],
    crop: {
      rect: { x: 0, y: 0, width: 1, height: 1 },
      aspectRatio: 'as-shot',
      orientation,
      grid: 'thirds',
      rotation: 0,
      straighten: 0,
      flipX: false,
      flipY: false,
    },
  };
}

export function cloneEditState(state: EditState): EditState {
  return structuredClone(state);
}

export const DEFAULT_FILM_CONTROLS: Pick<
  EditState,
  | 'printMedium'
  | 'pushPull'
  | 'filmDensity'
  | 'filmCompression'
  | 'halation'
  | 'bloom'
  | 'grain'
  | 'grainSize'
  | 'fade'
  | 'vignette'
  | 'lightLeak'
> = {
  printMedium: 'auto',
  pushPull: 0,
  filmDensity: 0,
  filmCompression: 0,
  halation: 0,
  bloom: 0,
  grain: 0,
  grainSize: 1.5,
  fade: 0,
  vignette: 0,
  lightLeak: 0,
};

export function getLookCoupledFilm(
  look: FilmLook | undefined,
): Pick<EditState, 'grain' | 'halation' | 'bloom' | 'printMedium'> {
  if (!look || look.id === 'original') {
    return { grain: 0, halation: 0, bloom: 0, printMedium: 'auto' };
  }
  return {
    grain: look.defaultGrain ?? 0,
    halation: look.defaultHalation ?? look.chemistry?.baseHalation ?? 0,
    bloom: look.defaultBloom ?? 0,
    printMedium: look.defaultPrint ?? look.chemistry?.printMedium ?? 'auto',
  };
}

/**
 * Transitions from prevLook to nextLook with coupled Film controls:
 * - Switching away from a custom recipeEdits look reverts recipe-seeded fields that still match the recipe.
 * - Returning to Original flushes all Film tab controls (DEFAULT_FILM_CONTROLS), keeping Light/Colour/Spots/Heal/Crop.
 * - Selecting any Lab / Film / Cine / Color / B&W stock applies its coupled grain/halation/bloom/printMedium
 *   directly into EditState so Film dials reflect the real active values and users can dial them to 0.
 */
export function applyLookSelection(
  current: EditState,
  prevLook: FilmLook | undefined,
  nextLook: FilmLook,
  photoW: number,
  photoH: number,
): EditState {
  const next = cloneEditState(current);
  const def = createDefaultEditState(photoW, photoH);

  if (prevLook?.recipeEdits) {
    const nextRec = next as unknown as Record<string, unknown>;
    const prevRec = prevLook.recipeEdits as unknown as Record<string, unknown>;
    const defRec = def as unknown as Record<string, unknown>;
    for (const key of Object.keys(prevRec)) {
      if (key === 'crop' || key === 'lookId' || key === 'lookStrength') continue;
      if (prevRec[key] !== undefined && JSON.stringify(nextRec[key]) === JSON.stringify(prevRec[key])) {
        nextRec[key] = structuredClone(defRec[key]);
      }
    }
  }

  next.lookId = nextLook.id;
  next.lookStrength = nextLook.id === 'original' ? 100 : (current.lookId === 'original' ? 100 : current.lookStrength);

  if (nextLook.id === 'original') {
    Object.assign(next, DEFAULT_FILM_CONTROLS);
    return next;
  }

  if (nextLook.recipeEdits) {
    const applied = cloneEditState({ ...def, ...nextLook.recipeEdits });
    applied.lookId = nextLook.id;
    applied.crop = cloneEditState(current).crop;
    return applied;
  }

  Object.assign(next, getLookCoupledFilm(nextLook));
  return next;
}

export function hydrateEditState(
  partial: Partial<EditState> | undefined,
  width = 3,
  height = 2,
): EditState {
  const base = createDefaultEditState(width, height);
  if (!partial) return base;
  const merged: EditState = {
    ...base,
    ...partial,
    colorCopy: { ...base.colorCopy, ...(partial.colorCopy ?? {}) },
    curves: {
      rgb: partial.curves?.rgb?.length ? partial.curves.rgb.map((p) => ({ ...p })) : base.curves.rgb,
      red: partial.curves?.red?.length ? partial.curves.red.map((p) => ({ ...p })) : base.curves.red,
      green: partial.curves?.green?.length ? partial.curves.green.map((p) => ({ ...p })) : base.curves.green,
      blue: partial.curves?.blue?.length ? partial.curves.blue.map((p) => ({ ...p })) : base.curves.blue,
    },
    hsl: { ...base.hsl },
    pointColor: { ...base.pointColor, ...(partial.pointColor ?? {}) },
    wheels: {
      lift: { ...base.wheels.lift, ...(partial.wheels?.lift ?? {}) },
      gamma: { ...base.wheels.gamma, ...(partial.wheels?.gamma ?? {}) },
      gain: { ...base.wheels.gain, ...(partial.wheels?.gain ?? {}) },
    },
    masks: Array.isArray(partial.masks)
      ? partial.masks.map((m) => ({
          ...m,
          highlights: m.highlights ?? 0,
          shadows: m.shadows ?? 0,
          strokes: m.strokes ? m.strokes.map((s) => ({ ...s })) : undefined,
        }))
      : [],
    healSpots: Array.isArray(partial.healSpots) ? partial.healSpots.map((h) => ({ ...h })) : [],
    crop: {
      ...base.crop,
      ...(partial.crop ?? {}),
      straighten: partial.crop?.straighten ?? 0,
      rect: { ...base.crop.rect, ...(partial.crop?.rect ?? {}) },
    },
  };
  for (const ch of HSL_CHANNELS) {
    if (partial.hsl?.[ch.id]) {
      merged.hsl[ch.id] = { ...base.hsl[ch.id], ...partial.hsl[ch.id] };
    }
  }
  const pc = merged.pointColor;
  if (pc.active && (pc.hueShift || pc.satShift || pc.lumShift)) {
    const chId = hueToNearestChannel(pc.targetHue);
    const cur = merged.hsl[chId];
    if (!cur.hue && !cur.saturation && !cur.luminance) {
      merged.hsl[chId] = {
        hue: pc.hueShift,
        saturation: pc.satShift,
        luminance: pc.lumShift,
        targetHue: Math.round(((pc.targetHue % 360) + 360) % 360) % 360,
        targetSat: pc.targetSat,
        targetLum: pc.targetLum,
        hex: pc.hex,
        range: pc.range,
      };
      merged.pointColor = createDefaultPointColor();
    }
  }
  if (merged.texture) {
    merged.clarity = clamp(Math.round(merged.clarity + merged.texture * 0.55), -100, 100);
    merged.texture = 0;
  }
  return merged;
}

export function isCurveModified(pts: readonly { x: number; y: number }[]): boolean {
  if (pts.length !== 2) return pts.some((p) => Math.abs(p.x - p.y) > 0.004);
  return Math.abs(pts[0].x) > 0.004 || Math.abs(pts[0].y) > 0.004 || Math.abs(pts[1].x - 1) > 0.004 || Math.abs(pts[1].y - 1) > 0.004;
}

export function isAnyCurveModified(curves: ToneCurves): boolean {
  return (['rgb', 'red', 'green', 'blue'] as CurveChannelId[]).some((k) => isCurveModified(curves[k]));
}

export function isHslModified(edits: EditState): boolean {
  if (edits.pointColor.active && (edits.pointColor.hueShift || edits.pointColor.satShift || edits.pointColor.lumShift)) {
    return true;
  }
  return HSL_CHANNELS.some((ch) => {
    const v = edits.hsl[ch.id];
    const hasShift = v.hue !== 0 || v.saturation !== 0 || v.luminance !== 0;
    const hasTarget = v.targetHue !== undefined && angularHueDistance(v.targetHue, ch.hueDeg) >= 1;
    const hasRange = v.range !== undefined && Math.abs(v.range - ch.defaultRange) >= 0.5;
    return hasShift || hasTarget || hasRange;
  });
}

export function isWheelsModified(wheels: ColorWheels): boolean {
  return (
    Math.abs(wheels.lift.x) > 0.005 || Math.abs(wheels.lift.y) > 0.005 || wheels.lift.luma !== 0 ||
    Math.abs(wheels.gamma.x) > 0.005 || Math.abs(wheels.gamma.y) > 0.005 || wheels.gamma.luma !== 0 ||
    Math.abs(wheels.gain.x) > 0.005 || Math.abs(wheels.gain.y) > 0.005 || wheels.gain.luma !== 0
  );
}

export function inscribedRotateScale(w: number, h: number, deg: number): number {
  const a = Math.abs((deg * Math.PI) / 180);
  if (a < 1e-5 || w <= 0 || h <= 0) return 1;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return Math.max(c + (h / w) * s, c + (w / h) * s);
}

export function isCropModified(edits: EditState): boolean {
  const c = edits.crop;
  return (
    c.rotation !== 0 || Math.abs(c.straighten ?? 0) > 0.05 || c.flipX || c.flipY ||
    Math.abs(c.rect.x) > 0.002 || Math.abs(c.rect.y) > 0.002 ||
    Math.abs(c.rect.width - 1) > 0.002 || Math.abs(c.rect.height - 1) > 0.002
  );
}

export function countActiveEdits(edits: EditState): number {
  let n = 0;
  if (edits.lookId !== 'original') n++;
  if (edits.printMedium !== 'auto') n++;
  if (edits.pushPull || edits.filmDensity || edits.filmCompression || edits.halation || edits.bloom || edits.grain || Math.abs(edits.grainSize - 1.5) > 0.05 || edits.fade || edits.vignette || edits.lightLeak) n++;
  if (edits.colorCopy.active) n++;
  if (edits.exposure || edits.contrast || edits.highlights || edits.shadows || edits.whites || edits.blacks) n++;
  if (edits.temperature || edits.tint || edits.vibrance || edits.saturation || edits.skinTone) n++;
  if (edits.clarity || edits.texture || edits.dehaze || edits.sharpen || edits.denoise) n++;
  if (isAnyCurveModified(edits.curves)) n++;
  if (isHslModified(edits)) n++;
  if (isWheelsModified(edits.wheels)) n++;
  if (edits.masks.length > 0) n++;
  if (edits.healSpots.length > 0) n++;
  if (isCropModified(edits)) n++;
  return n;
}

export function isEditModified(edits: EditState): boolean {
  return countActiveEdits(edits) > 0;
}

// ── Non-destructive Undo/Redo History Timeline ──────────────────────────────
export type { HistoryEntry, HistoryState };

export function createHistory(initial: EditState): HistoryState {
  return {
    entries: [{ label: 'Original', state: cloneEditState(initial), ts: Date.now() }],
    index: 0,
  };
}

export function cloneHistory(history: HistoryState): HistoryState {
  return {
    entries: history.entries.map((e) => ({
      label: e.label,
      state: cloneEditState(e.state),
      ts: e.ts,
    })),
    index: clamp(history.index, 0, Math.max(0, history.entries.length - 1)),
  };
}

export function hydrateHistory(
  raw: HistoryState | undefined,
  currentEdits: EditState,
  width = 3,
  height = 2,
): HistoryState {
  const cur = hydrateEditState(currentEdits, width, height);
  if (raw && Array.isArray(raw.entries) && raw.entries.length > 0) {
    let entries: HistoryEntry[] = raw.entries.map((e) => ({
      label: typeof e?.label === 'string' && e.label ? e.label : 'Edit',
      state: hydrateEditState(e?.state, width, height),
      ts: typeof e?.ts === 'number' ? e.ts : Date.now(),
    }));
    let idx = clamp(typeof raw.index === 'number' ? raw.index : entries.length - 1, 0, entries.length - 1);
    if (isEditModified(entries[0].state)) {
      if (entries[0].label === 'Original') {
        entries[0] = { ...entries[0], label: 'Previous edits' };
      }
      entries = [
        { label: 'Original', state: createDefaultEditState(width, height), ts: Math.max(0, entries[0].ts - 1) },
        ...entries,
      ];
      idx += 1;
    }
    if (entries.length > 80) {
      const overflow = entries.length - 80;
      const dropFront = Math.min(overflow, Math.max(0, idx - 1));
      if (dropFront > 0) {
        entries = [entries[0], ...entries.slice(1 + dropFront)];
        idx -= dropFront;
      }
      if (entries.length > 80) {
        entries = entries.slice(0, 80);
        idx = clamp(idx, 0, entries.length - 1);
      }
    }
    if (JSON.stringify(entries[idx].state) !== JSON.stringify(cur)) {
      const next = entries.slice(0, idx + 1);
      next.push({ label: 'Restored edits', state: cloneEditState(cur), ts: Date.now() });
      if (next.length > 80) {
        const trimmed = [next[0], ...next.slice(next.length - 79)];
        return { entries: trimmed, index: trimmed.length - 1 };
      }
      return { entries: next, index: next.length - 1 };
    }
    return { entries, index: idx };
  }
  if (isEditModified(cur)) {
    const now = Date.now();
    return {
      entries: [
        { label: 'Original', state: createDefaultEditState(width, height), ts: now - 1 },
        { label: 'Previous edits', state: cloneEditState(cur), ts: now },
      ],
      index: 1,
    };
  }
  return createHistory(cur);
}

export function getPresentState(history: HistoryState): EditState {
  return history.entries[history.index].state;
}

export function pushHistory(history: HistoryState, next: EditState, label: string): HistoryState {
  const sliced = history.entries.slice(0, history.index + 1);
  sliced.push({ label, state: cloneEditState(next), ts: Date.now() });
  if (sliced.length > 80) {
    const trimmed = [sliced[0], ...sliced.slice(sliced.length - 79)];
    return { entries: trimmed, index: trimmed.length - 1 };
  }
  return { entries: sliced, index: sliced.length - 1 };
}

export function undoHistory(history: HistoryState): HistoryState {
  if (history.index <= 0) return history;
  return { ...history, index: history.index - 1 };
}

export function redoHistory(history: HistoryState): HistoryState {
  if (history.index >= history.entries.length - 1) return history;
  return { ...history, index: history.index + 1 };
}

export function jumpHistory(history: HistoryState, idx: number): HistoryState {
  const clamped = clamp(idx, 0, history.entries.length - 1);
  return { ...history, index: clamped };
}

// ── Crop & Geometry Math ────────────────────────────────────────────────────
export function getOrientedDimensions(w: number, h: number, rotation: 0 | 90 | 180 | 270): { width: number; height: number } {
  return rotation === 90 || rotation === 270 ? { width: h, height: w } : { width: w, height: w > 0 ? h : h };
}

export function getAspectRatioValue(
  ratio: AspectRatioId,
  orientation: CropOrientation,
  imgW: number,
  imgH: number,
): number | null {
  if (ratio === 'free') return null;
  if (ratio === 'as-shot') return imgW > 0 && imgH > 0 ? imgW / imgH : 1;
  const map: Record<Exclude<AspectRatioId, 'free' | 'as-shot'>, number> = {
    '1:1': 1,
    '4:5': 4 / 5,
    '3:2': 3 / 2,
    '4:3': 4 / 3,
    '16:9': 16 / 9,
  };
  let v = map[ratio];
  if (ratio !== '1:1') {
    const isLand = v >= 1;
    if (orientation === 'landscape' && !isLand) v = 1 / v;
    if (orientation === 'portrait' && isLand) v = 1 / v;
  }
  return v;
}

export function constrainCropRect(
  rect: CropRect,
  targetRatio: number | null,
  imgW: number,
  imgH: number,
): CropRect {
  const minSize = 0.1;
  let x = clamp(rect.x, 0, 1 - minSize);
  let y = clamp(rect.y, 0, 1 - minSize);
  let width = clamp(rect.width, minSize, 1 - x);
  let height = clamp(rect.height, minSize, 1 - y);

  if (targetRatio && imgW > 0 && imgH > 0) {
    const imgRatio = imgW / imgH;
    const normRatio = targetRatio / imgRatio; // width / height in normalized 0..1 space
    const cx = x + width / 2;
    const cy = y + height / 2;
    if (width / height > normRatio) {
      width = height * normRatio;
    } else {
      height = width / normRatio;
    }
    if (width > 1) {
      width = 1;
      height = width / normRatio;
    }
    if (height > 1) {
      height = 1;
      width = height * normRatio;
    }
    x = clamp(cx - width / 2, 0, 1 - width);
    y = clamp(cy - height / 2, 0, 1 - height);
  }
  return { x, y, width, height };
}

// ── Color Conversion & Histograms ───────────────────────────────────────────
export function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const mx = Math.max(rn, gn, bn);
  const mn = Math.min(rn, gn, bn);
  const l = (mx + mn) / 2;
  const d = mx - mn;
  if (d === 0) return [0, 0, l];
  const s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  let h = 0;
  if (mx === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6;
  else if (mx === gn) h = ((bn - rn) / d + 2) / 6;
  else h = ((rn - gn) / d + 4) / 6;
  return [h * 360, s, l];
}

export function hslToHex(hDeg: number, s: number, l: number): string {
  const h = (((hDeg % 360) + 360) % 360) / 360;
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const hue2rgb = (t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  const toHex = (v: number) => Math.round(clamp(v, 0, 1) * 255).toString(16).padStart(2, '0');
  return `#${toHex(hue2rgb(h + 1 / 3))}${toHex(hue2rgb(h))}${toHex(hue2rgb(h - 1 / 3))}`;
}

export function computeHueHistogram(pixels: Uint8ClampedArray, binCount = 64): number[] {
  const bins = new Float32Array(binCount);
  const step = Math.max(4, Math.floor(pixels.length / (4 * 3200)) * 4);
  for (let i = 0; i < pixels.length; i += step) {
    const r = pixels[i];
    const g = pixels[i + 1];
    const b = pixels[i + 2];
    const [h, s] = rgbToHsl(r, g, b);
    if (s < 0.1) continue;
    const bin = Math.min(binCount - 1, Math.floor(hueToGraphX(h) * binCount));
    bins[bin] += s;
  }
  let maxV = 0.001;
  for (let i = 0; i < binCount; i++) if (bins[i] > maxV) maxV = bins[i];
  return Array.from(bins, (v) => v / maxV);
}

export function computeHueHistogram60(pixels: Uint8ClampedArray): number[] {
  return computeHueHistogram(pixels, 60);
}

export function computeRgbHistogram(pixels: Uint8ClampedArray): HistogramData {
  const r = new Uint32Array(64);
  const g = new Uint32Array(64);
  const b = new Uint32Array(64);
  const l = new Uint32Array(64);
  const step = Math.max(4, Math.floor(pixels.length / (4 * 6000)) * 4);
  for (let i = 0; i < pixels.length; i += step) {
    const rv = pixels[i];
    const gv = pixels[i + 1];
    const bv = pixels[i + 2];
    const lv = (rv * 0.2126 + gv * 0.7152 + bv * 0.0722) | 0;
    r[rv >> 2]++;
    g[gv >> 2]++;
    b[bv >> 2]++;
    l[clamp(lv, 0, 255) >> 2]++;
  }
  let max = 1;
  for (let i = 1; i < 63; i++) {
    max = Math.max(max, r[i], g[i], b[i], l[i]);
  }
  return { r, g, b, l, max };
}

export function computeColorCopyFromPixels(pixels: Uint8ClampedArray, sourceName: string): ColorCopyGrade {
  let sR = 0, sG = 0, sB = 0, sN = 0;
  let mR = 0, mG = 0, mB = 0, mN = 0;
  let hR = 0, hG = 0, hB = 0, hN = 0;
  let sumLum = 0, sumLum2 = 0, sumSat = 0, n = 0;

  const step = Math.max(4, Math.floor(pixels.length / (4 * 4000)) * 4);
  for (let i = 0; i < pixels.length; i += step) {
    const r = pixels[i] / 255;
    const g = pixels[i + 1] / 255;
    const b = pixels[i + 2] / 255;
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const mx = Math.max(r, g, b);
    const mn = Math.min(r, g, b);
    const sat = mx > 0 ? (mx - mn) / mx : 0;
    sumLum += lum;
    sumLum2 += lum * lum;
    sumSat += sat;
    n++;

    if (lum < 0.33) {
      sR += r - lum; sG += g - lum; sB += b - lum; sN++;
    } else if (lum < 0.67) {
      mR += r - lum; mG += g - lum; mB += b - lum; mN++;
    } else {
      hR += r - lum; hG += g - lum; hB += b - lum; hN++;
    }
  }

  const avg = (s: number, c: number) => (c > 0 ? clamp((s / c) * 0.55, -0.18, 0.18) : 0);
  const meanLum = n > 0 ? sumLum / n : 0.5;
  const stdLum = n > 0 ? Math.sqrt(Math.max(0, sumLum2 / n - meanLum * meanLum)) : 0.2;
  const meanSat = n > 0 ? sumSat / n : 0.35;

  return {
    active: true,
    sourceName,
    strength: 75,
    shadowShift: [avg(sR, sN), avg(sG, sN), avg(sB, sN)],
    midShift: [avg(mR, mN), avg(mG, mN), avg(mB, mN)],
    highlightShift: [avg(hR, hN), avg(hG, hN), avg(hB, hN)],
    contrastDelta: clamp((stdLum - 0.24) * 1.1, -0.25, 0.25),
    saturationDelta: clamp((meanSat - 0.35) * 0.65, -0.3, 0.3),
  };
}

export function angularHueDistance(a: number, b: number): number {
  const diff = Math.abs((((a - b) % 360) + 540) % 360 - 180);
  return diff;
}

/** Lightweight CSS filter approximation for live Gallery contact-sheet previews. */
export function buildCssFilterPreview(edits: EditState): string {
  const filters: string[] = [];
  const ev = edits.exposure + edits.pushPull * 0.65;
  const brightness = clamp(Math.pow(2, ev * 0.65) + (edits.highlights + edits.shadows) * 0.001, 0.35, 2.2);
  if (Math.abs(brightness - 1) > 0.01) filters.push(`brightness(${brightness.toFixed(3)})`);

  const contrast = clamp(1 + edits.contrast / 140 + edits.filmDensity / 350, 0.45, 1.85);
  if (Math.abs(contrast - 1) > 0.01) filters.push(`contrast(${contrast.toFixed(3)})`);

  const sat = clamp(1 + (edits.saturation + edits.vibrance * 0.5) / 110, 0, 2);
  if (Math.abs(sat - 1) > 0.01) filters.push(`saturate(${sat.toFixed(3)})`);

  if (edits.temperature > 2) {
    filters.push(`sepia(${clamp(edits.temperature / 260, 0, 0.45).toFixed(3)})`);
  } else if (edits.temperature < -2) {
    filters.push(`hue-rotate(${clamp(edits.temperature * 0.22, -24, 0).toFixed(1)}deg)`);
  }
  if (edits.lookId.includes('double-x') || edits.lookId.includes('trix') || edits.lookId.includes('acros') || edits.lookId.includes('hp5') || edits.lookId.includes('xp2') || edits.lookId.includes('ortho') || edits.lookId.includes('scala')) {
    filters.push(`grayscale(${clamp(edits.lookStrength / 100, 0, 1).toFixed(2)})`);
  }
  return filters.length ? filters.join(' ') : 'none';
}

