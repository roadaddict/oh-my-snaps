export interface PointColorRule {
  enabled?: boolean;
  h: number;
  s: number;
  range?: number;
  smoothness?: number | null;
  lumLo?: number;
  lumHi?: number | null;
  hue?: number;
  sat?: number;
  lum?: number;
}

export function r2hsv(r: number, g: number, b: number): [number, number, number] {
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  const d = mx - mn;
  let h = 0;
  const s = mx > 0 ? d / mx : 0;
  const v = mx;
  if (d > 0) {
    if (mx === r) h = ((g - b) / d) % 6;
    else if (mx === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h = (h / 6 + 1) % 1;
  }
  return [h, s, v];
}

export function hsv2r(h: number, s: number, v: number): [number, number, number] {
  const i = Math.floor(h * 6) % 6;
  const f = h * 6 - Math.floor(h * 6);
  const p = v * (1 - s);
  const q = v * (1 - f * s);
  const t = v * (1 - (1 - f) * s);
  const table: [number, number, number][] = [
    [v, t, p],
    [q, v, p],
    [p, v, t],
    [p, q, v],
    [t, p, v],
    [v, p, q],
  ];
  return table[Math.max(0, Math.min(5, i))];
}

const HSL_BANDS_ORDER = ['Red', 'Orange', 'Yellow', 'Green', 'Aqua', 'Blue', 'Purple', 'Magenta'] as const;
const HSL_CENTERS = [0, 30 / 360, 60 / 360, 120 / 360, 180 / 360, 220 / 360, 280 / 360, 320 / 360];
const HSL_LUM_SCALES = [0.05, 0.05, 0.09, 0.11, 0.12, 0.12, 0.11, 0.09];

export function applyHSL(
  r: number,
  g: number,
  b: number,
  hA: Record<string, number>,
  sA: Record<string, number>,
  lA: Record<string, number>,
): [number, number, number] {
  const [h, s, v] = r2hsv(r, g, b);
  let dh = 0;
  let ds = 0;
  let dv = 0;
  for (let i = 0; i < 8; i++) {
    let df = Math.abs(h - HSL_CENTERS[i]);
    if (df > 0.5) df = 1 - df;
    const w = Math.max(0, 1 - Math.pow(df / 0.1, 2)) * Math.min(1, s * 3);
    const key = HSL_BANDS_ORDER[i];
    dh += (w * (hA[key] || 0)) / 360;
    ds += w * ((sA[key] || 0) / 100) * 0.55;
    dv += w * ((lA[key] || 0) / 100) * HSL_LUM_SCALES[i];
  }
  return hsv2r((h + dh + 1) % 1, Math.max(0, Math.min(1, s + ds)), Math.max(0, Math.min(1, v + dv)));
}

export function pcWeight(h: number, s: number, pt: PointColorRule, v?: number): number {
  if (pt.enabled === false) return 0;
  let df = Math.abs(h - pt.h);
  if (df > 0.5) df = 1 - df;
  const hHalf = 0.03 + ((pt.range || 0) / 100) * 0.22;
  const sHalf = 0.15 + ((pt.range || 0) / 100) * 0.55;
  const smooth = Math.max(0, Math.min(100, pt.smoothness == null ? 50 : pt.smoothness));
  const edgePower = Math.pow(2, (50 - smooth) / 50);
  const wh = Math.pow(Math.max(0, 1 - Math.pow(df / hHalf, 2)), edgePower);
  const ws = pt.s < 0 ? 1 : Math.pow(Math.max(0, 1 - Math.pow((s - pt.s) / sHalf, 2)), edgePower);
  let wl = 1;
  if (v != null && ((pt.lumLo || 0) > 0 || (pt.lumHi != null && pt.lumHi < 100))) {
    const lo = (pt.lumLo || 0) / 100;
    const hi = (pt.lumHi == null ? 100 : pt.lumHi) / 100;
    const soft = 0.02 + smooth / 100 * 0.08;
    wl = Math.max(0, Math.min(1, (v - lo) / soft + 1)) * Math.max(0, Math.min(1, (hi - v) / soft + 1));
  }
  return wh * ws * Math.min(1, s * 3) * wl;
}

export function applyPointColors(
  r: number,
  g: number,
  b: number,
  points: readonly PointColorRule[] | null | undefined,
): [number, number, number] {
  if (!points || !points.length) return [r, g, b];
  const [h, s, v] = r2hsv(r, g, b);
  let dh = 0;
  let ds = 0;
  let dv = 0;
  for (const pt of points) {
    const w = pcWeight(h, s, pt, v);
    if (w <= 0) continue;
    dh += (w * (pt.hue || 0) * 0.45) / 360;
    ds += w * ((pt.sat || 0) / 100) * 0.55;
    dv += w * ((pt.lum || 0) / 100) * 0.11;
  }
  return hsv2r((h + dh + 1) % 1, Math.max(0, Math.min(1, s + ds)), Math.max(0, Math.min(1, v + dv)));
}

export function hslExpandCoarse(d: Uint8Array, S: number): void {
  const S2 = S * S;
  const av = (o: number, a: number, b: number) => {
    d[o] = (d[a] + d[b] + 1) >> 1;
    d[o + 1] = (d[a + 1] + d[b + 1] + 1) >> 1;
    d[o + 2] = (d[a + 2] + d[b + 2] + 1) >> 1;
  };
  for (let bi = 0; bi < S; bi += 2)
    for (let g = 0; g < S; g += 2)
      for (let r = 1; r < S; r += 2) {
        const o = (bi * S2 + g * S + r) * 3;
        av(o, o - 3, o + 3);
      }
  for (let bi = 0; bi < S; bi += 2)
    for (let g = 1; g < S; g += 2)
      for (let r = 0; r < S; r++) {
        const o = (bi * S2 + g * S + r) * 3;
        av(o, o - S * 3, o + S * 3);
      }
  for (let bi = 1; bi < S; bi += 2)
    for (let g = 0; g < S; g++)
      for (let r = 0; r < S; r++) {
        const o = (bi * S2 + g * S + r) * 3;
        av(o, o - S2 * 3, o + S2 * 3);
      }
}

export function bakeHslCube(
  hA: Record<string, number>,
  sA: Record<string, number>,
  lA: Record<string, number>,
  pts: readonly PointColorRule[] | null | undefined,
  S: number,
  step: number,
): Uint8Array<ArrayBuffer> {
  const S2 = S * S;
  const d = new Uint8Array(S * S * S * 3);
  const n = S - 1;
  for (let bi = 0; bi < S; bi += step) {
    for (let g = 0; g < S; g += step) {
      for (let r = 0; r < S; r += step) {
        let [R, G, B] = applyHSL(r / n, g / n, bi / n, hA, sA, lA);
        if (pts) [R, G, B] = applyPointColors(R, G, B, pts);
        const o = (bi * S2 + g * S + r) * 3;
        d[o] = (R * 255 + 0.5) | 0;
        d[o + 1] = (G * 255 + 0.5) | 0;
        d[o + 2] = (B * 255 + 0.5) | 0;
      }
    }
  }
  if (step === 2) hslExpandCoarse(d, S);
  return d;
}

export function pcName(pt: { name?: unknown } | null | undefined, i: number): string {
  return pt && typeof pt.name === 'string' && pt.name.trim() ? pt.name.trim() : `Point ${i + 1}`;
}
