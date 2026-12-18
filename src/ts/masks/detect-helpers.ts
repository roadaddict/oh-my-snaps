import { _boxFilterMean, _samDilateBinary } from './matte.ts';

export const MSK_COCO = [
  'person', 'bicycle', 'car', 'motorcycle', 'airplane', 'bus', 'train', 'truck', 'boat',
  'traffic light', 'fire hydrant', 'stop sign', 'parking meter', 'bench', 'bird', 'cat', 'dog',
  'horse', 'sheep', 'cow', 'elephant', 'bear', 'zebra', 'giraffe', 'backpack', 'umbrella',
  'handbag', 'tie', 'suitcase', 'frisbee', 'skis', 'snowboard', 'sports ball', 'kite',
  'baseball bat', 'baseball glove', 'skateboard', 'surfboard', 'tennis racket', 'bottle',
  'wine glass', 'cup', 'fork', 'knife', 'spoon', 'bowl', 'banana', 'apple', 'sandwich',
  'orange', 'broccoli', 'carrot', 'hot dog', 'pizza', 'donut', 'cake', 'chair', 'couch',
  'potted plant', 'bed', 'dining table', 'toilet', 'tv', 'laptop', 'mouse', 'remote',
  'keyboard', 'cell phone', 'microwave', 'oven', 'toaster', 'sink', 'refrigerator', 'book',
  'clock', 'vase', 'scissors', 'teddy bear', 'hair drier', 'toothbrush',
];

export const MSK_ANIMALS = new Set([
  'bird', 'cat', 'dog', 'horse', 'sheep', 'cow', 'elephant', 'bear', 'zebra', 'giraffe',
]);

export interface SceneBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface SceneDet {
  label: string;
  score: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface SceneChip {
  id: string;
  label: string;
  kind: string;
  group: 'people' | 'animals' | 'objects';
  score: number;
  box: SceneBox;
}

export function mskDetGroup(label: string): 'people' | 'animals' | 'objects' {
  return label === 'person' ? 'people' : MSK_ANIMALS.has(label) ? 'animals' : 'objects';
}

export function mskDetName(label: string | undefined): string {
  const fix: Record<string, string> = {
    tv: 'TV',
    'cell phone': 'Phone',
    'dining table': 'Table',
    'sports ball': 'Ball',
    'potted plant': 'Plant',
    'hair drier': 'Hair dryer',
  };
  const s = (label && fix[label]) || String(label || 'object');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function mskSceneList(
  dets: SceneDet[] | null | undefined,
  opt: { people?: number; animals?: number; objects?: number; minArea?: number; cap?: number } = {},
): SceneChip[] {
  const thr = {
    people: opt.people ?? 0.45,
    animals: opt.animals ?? 0.45,
    objects: opt.objects ?? 0.55,
  };
  const minA = opt.minArea ?? 0.0025;
  const cap = opt.cap ?? 12;
  const area = (d: SceneBox) => Math.max(0, d.x1 - d.x0) * Math.max(0, d.y1 - d.y0);
  const ok = (dets || [])
    .filter((d) => d && Number.isFinite(d.score) && d.score >= thr[mskDetGroup(d.label)] && area(d) >= minA)
    .sort((a, b) => b.score - a.score);
  const kept: SceneDet[] = [];
  for (const d of ok) {
    const g = mskDetGroup(d.label);
    const dup = kept.some((k) => {
      if (mskDetGroup(k.label) !== g) return false;
      const iw = Math.max(0, Math.min(k.x1, d.x1) - Math.max(k.x0, d.x0));
      const ih = Math.max(0, Math.min(k.y1, d.y1) - Math.max(k.y0, d.y0));
      const inter = iw * ih;
      const sm = Math.min(area(k), area(d));
      return sm > 0 && (k.label === d.label ? inter / sm >= 0.8 : inter / (area(k) + area(d) - inter) >= 0.7);
    });
    if (!dup) kept.push(d);
  }
  const order = { people: 0, animals: 1, objects: 2 };
  const top = kept
    .slice(0, cap)
    .sort((a, b) => order[mskDetGroup(a.label)] - order[mskDetGroup(b.label)] || a.x0 + a.x1 - (b.x0 + b.x1));
  const count: Record<string, number> = {};
  const seen: Record<string, number> = {};
  top.forEach((d) => {
    count[d.label] = (count[d.label] || 0) + 1;
  });
  return top.map((d) => {
    const n = (seen[d.label] = (seen[d.label] || 0) + 1);
    const g = mskDetGroup(d.label);
    return {
      id: d.label.replace(/\s+/g, '_') + (n - 1),
      label: mskDetName(d.label) + (count[d.label] > 1 ? ' ' + n : ''),
      kind: d.label,
      group: g,
      score: d.score,
      box: { x0: d.x0, y0: d.y0, x1: d.x1, y1: d.y1 },
    };
  });
}

export function mskDetectRematch(
  list: SceneChip[] | null | undefined,
  det: Pick<SceneChip, 'kind' | 'group'> | null | undefined,
  oldBox: SceneBox | null | undefined,
): SceneChip | null {
  if (!det || !Array.isArray(list)) return null;
  const withBox = list.filter((c) => c && c.box);
  let pool = withBox.filter((c) => c.kind === det.kind);
  if (!pool.length) pool = withBox.filter((c) => c.group === det.group && det.group !== 'objects');
  if (!pool.length) return null;
  const area = (b: SceneBox) => Math.max(0, b.x1 - b.x0) * Math.max(0, b.y1 - b.y0);
  const iou = (a: SceneBox | null | undefined, b: SceneBox | null | undefined) => {
    if (!a || !b) return 0;
    const iw = Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0));
    const ih = Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
    const i = iw * ih;
    const u = area(a) + area(b) - i;
    return u > 0 ? i / u : 0;
  };
  const best = pool.map((c) => ({ c, o: iou(c.box, oldBox) })).sort((a, b) => b.o - a.o || area(b.c.box) - area(a.c.box))[0];
  return best.o > 0.02 ? best.c : pool.slice().sort((a, b) => area(b.box) - area(a.box))[0];
}

export function mskOtsu(hist: ArrayLike<number>): number {
  let tot = 0;
  let sum = 0;
  for (let i = 0; i < 256; i++) {
    tot += hist[i];
    sum += i * hist[i];
  }
  if (!tot) return 128;
  let wB = 0;
  let sB = 0;
  let best = -1;
  let t0 = 128;
  let t1 = 128;
  for (let i = 0; i < 256; i++) {
    wB += hist[i];
    if (!wB) continue;
    const wF = tot - wB;
    if (!wF) break;
    sB += i * hist[i];
    const mB = sB / wB;
    const mF = (sum - sB) / wF;
    const v = wB * wF * (mB - mF) * (mB - mF);
    if (v > best * (1 + 1e-9)) {
      best = v;
      t0 = t1 = i;
    } else if (v >= best * (1 - 1e-9)) t1 = i;
  }
  return Math.round((t0 + t1) / 2);
}

export function mskComponents(
  px: ArrayLike<number>,
  w: number,
  h: number,
  thr = 127,
): { lab: Int32Array; n: number; area: number[]; minY: number[]; maxY: number[]; sumY: number[]; border: number[] } {
  const lab = new Int32Array(w * h);
  const stack = new Int32Array(w * h);
  const area = [0];
  const minY = [0];
  const maxY = [0];
  const sumY = [0];
  const border = [0];
  let n = 0;
  for (let s = 0; s < w * h; s++) {
    if (lab[s] || px[s] <= thr) continue;
    n++;
    let sp = 0;
    let a = 0;
    let y0 = h;
    let y1 = 0;
    let sy = 0;
    let b = 0;
    stack[sp++] = s;
    lab[s] = n;
    while (sp) {
      const p = stack[--sp];
      const x = p % w;
      const y = (p - x) / w;
      a++;
      sy += y;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) b = 1;
      if (x > 0 && !lab[p - 1] && px[p - 1] > thr) {
        lab[p - 1] = n;
        stack[sp++] = p - 1;
      }
      if (x < w - 1 && !lab[p + 1] && px[p + 1] > thr) {
        lab[p + 1] = n;
        stack[sp++] = p + 1;
      }
      if (y > 0 && !lab[p - w] && px[p - w] > thr) {
        lab[p - w] = n;
        stack[sp++] = p - w;
      }
      if (y < h - 1 && !lab[p + w] && px[p + w] > thr) {
        lab[p + w] = n;
        stack[sp++] = p + w;
      }
    }
    area.push(a);
    minY.push(y0);
    maxY.push(y1);
    sumY.push(sy);
    border.push(b);
  }
  return { lab, n, area, minY, maxY, sumY, border };
}

export function mskCleanSpecks<T extends Uint8Array | Uint8ClampedArray>(
  px: T,
  w: number,
  h: number,
  minFrac = 0.0002,
  holeFrac = 0.0002,
): T {
  const N = w * h;
  const minA = Math.max(1, Math.round(N * minFrac));
  const holeA = Math.round(N * holeFrac);
  const c = mskComponents(px, w, h, 127);
  let big = 0;
  for (let l = 1; l <= c.n; l++) if (!big || c.area[l] > c.area[big]) big = l;
  for (let i = 0; i < N; i++) {
    const l = c.lab[i];
    if (l && l !== big && c.area[l] < minA) px[i] = 0;
  }
  if (holeA > 0) {
    const inv = new Uint8Array(N);
    for (let i = 0; i < N; i++) inv[i] = px[i] < 128 ? 255 : 0;
    const hc = mskComponents(inv, w, h, 127);
    for (let i = 0; i < N; i++) {
      const l = hc.lab[i];
      if (l && !hc.border[l] && hc.area[l] < holeA) px[i] = 255;
    }
  }
  return px;
}

export function mskSkyCleanup<T extends Uint8Array | Uint8ClampedArray>(
  px: T,
  w: number,
  h: number,
  opt: { rel?: number; holeFrac?: number } = {},
): T {
  const N = w * h;
  const c = mskComponents(px, w, h, 127);
  if (!c.n) return px;
  let main = 1;
  for (let l = 2; l <= c.n; l++) if (c.area[l] > c.area[main]) main = l;
  const mainCy = c.sumY[main] / c.area[main];
  const rel = opt.rel ?? 0.04;
  const drop = new Uint8Array(c.n + 1);
  for (let l = 1; l <= c.n; l++) if (l !== main && c.minY[l] > mainCy && c.area[l] < c.area[main] * rel) drop[l] = 1;
  for (let i = 0; i < N; i++) if (drop[c.lab[i]]) px[i] = 0;
  for (let i = 0; i < N; i++) {
    if (px[i] && px[i] < 128) {
      const x = i % w;
      let keep = false;
      for (const j of [i - 1, i + 1, i - w, i + w]) {
        if (j < 0 || j >= N || (j === i - 1 && x === 0) || (j === i + 1 && x === w - 1)) continue;
        if (px[j] >= 128) {
          keep = true;
          break;
        }
      }
      if (!keep) px[i] = 0;
    }
  }
  return mskCleanSpecks(px, w, h, 0, opt.holeFrac ?? 0.002);
}

export function _mskBilinear(src: Float32Array, sw: number, sh: number, W: number, H: number): Float32Array {
  const out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    const fy = Math.max(0, Math.min(sh - 1, ((y + 0.5) * sh) / H - 0.5));
    const y0 = fy | 0;
    const y1 = Math.min(sh - 1, y0 + 1);
    const ty = fy - y0;
    for (let x = 0; x < W; x++) {
      const fx = Math.max(0, Math.min(sw - 1, ((x + 0.5) * sw) / W - 0.5));
      const x0 = fx | 0;
      const x1 = Math.min(sw - 1, x0 + 1);
      const tx = fx - x0;
      const a = src[y0 * sw + x0] + (src[y0 * sw + x1] - src[y0 * sw + x0]) * tx;
      const b = src[y1 * sw + x0] + (src[y1 * sw + x1] - src[y1 * sw + x0]) * tx;
      out[y * W + x] = a + (b - a) * ty;
    }
  }
  return out;
}

export const _mskGuideCache = new WeakMap<
  object,
  { k: string; g: Float32Array; mI: Float32Array; mII: Float32Array }
>();

export function mskGuidedUpsample(
  src: ArrayLike<number>,
  sw: number,
  sh: number,
  W: number,
  H: number,
  rgba: object & ArrayLike<number>,
  opt: { r?: number; eps?: number } = {},
): Uint8ClampedArray {
  const N = W * H;
  const n = sw * sh;
  const out = new Uint8ClampedArray(N);
  const p = new Float32Array(n);
  for (let i = 0; i < n; i++) p[i] = src[i] / 255;
  if (!rgba || rgba.length !== N * 4 || (sw >= W && sh >= H)) {
    const u = _mskBilinear(p, sw, sh, W, H);
    for (let i = 0; i < N; i++) out[i] = u[i] * 255;
    return out;
  }
  const r = Math.max(1, Math.round(opt.r ?? 1));
  const eps = opt.eps ?? 1e-3;
  const gk = sw + 'x' + sh + '>' + W + 'x' + H + '|' + r;
  let gc = _mskGuideCache.get(rgba);
  if (!gc || gc.k !== gk) {
    const g = new Float32Array(n);
    const cnt = new Float32Array(n);
    const lx = new Int32Array(W);
    for (let x = 0; x < W; x++) lx[x] = Math.min(sw - 1, ((x * sw) / W) | 0);
    for (let y = 0; y < H; y++) {
      const row = Math.min(sh - 1, ((y * sh) / H) | 0) * sw;
      for (let x = 0, j = y * W * 4; x < W; x++, j += 4) {
        const k = row + lx[x];
        g[k] += 0.2126 * rgba[j] + 0.7152 * rgba[j + 1] + 0.0722 * rgba[j + 2];
        cnt[k]++;
      }
    }
    for (let i = 0; i < n; i++) g[i] = cnt[i] ? g[i] / cnt[i] / 255 : 0;
    const II = new Float32Array(n);
    for (let i = 0; i < n; i++) II[i] = g[i] * g[i];
    gc = { k: gk, g, mI: _boxFilterMean(g, sw, sh, r), mII: _boxFilterMean(II, sw, sh, r) };
    _mskGuideCache.set(rgba, gc);
  }
  const { g, mI, mII } = gc;
  const mP = _boxFilterMean(p, sw, sh, r);
  const IP = new Float32Array(n);
  for (let i = 0; i < n; i++) IP[i] = g[i] * p[i];
  const mIP = _boxFilterMean(IP, sw, sh, r);
  const A = new Float32Array(n);
  const B = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const v = mII[i] - mI[i] * mI[i];
    const c = mIP[i] - mI[i] * mP[i];
    A[i] = c / (v + eps);
    B[i] = mP[i] - A[i] * mI[i];
  }
  const mA = _boxFilterMean(A, sw, sh, r);
  const mB = _boxFilterMean(B, sw, sh, r);
  const hard = new Uint8Array(n);
  const inv = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    hard[i] = src[i] > 127 ? 255 : 0;
    inv[i] = hard[i] ? 0 : 255;
  }
  const nb = _samDilateBinary(inv, sw, sh, r + 1);
  const nf = _samDilateBinary(hard, sw, sh, r + 1);
  const bandL = new Float32Array(n);
  for (let i = 0; i < n; i++) bandL[i] = (src[i] > 8 && src[i] < 247) || (nb[i] && nf[i]) ? 1 : 0;
  const fxs = new Float32Array(W);
  const x0s = new Int32Array(W);
  const x1s = new Int32Array(W);
  for (let x = 0; x < W; x++) {
    const fx = Math.max(0, Math.min(sw - 1, ((x + 0.5) * sw) / W - 0.5));
    x0s[x] = fx | 0;
    x1s[x] = Math.min(sw - 1, x0s[x] + 1);
    fxs[x] = fx - x0s[x];
  }
  for (let y = 0; y < H; y++) {
    const fy = Math.max(0, Math.min(sh - 1, ((y + 0.5) * sh) / H - 0.5));
    const y0 = fy | 0;
    const y1 = Math.min(sh - 1, y0 + 1);
    const ty = fy - y0;
    const r0 = y0 * sw;
    const r1 = y1 * sw;
    for (let x = 0; x < W; x++) {
      const a0 = r0 + x0s[x];
      const a1 = r0 + x1s[x];
      const b0 = r1 + x0s[x];
      const b1 = r1 + x1s[x];
      const tx = fxs[x];
      const lerp = (T: Float32Array) => {
        const t = T[a0] + (T[a1] - T[a0]) * tx;
        const b = T[b0] + (T[b1] - T[b0]) * tx;
        return t + (b - t) * ty;
      };
      const u = lerp(p);
      const i = y * W + x;
      const t = bandL[a0] || bandL[a1] || bandL[b0] || bandL[b1] ? lerp(bandL) : 0;
      if (t > 0) {
        const j = i * 4;
        const I = (0.2126 * rgba[j] + 0.7152 * rgba[j + 1] + 0.0722 * rgba[j + 2]) / 255;
        const q = Math.max(0, Math.min(1, lerp(mA) * I + lerp(mB)));
        out[i] = (q * t + u * (1 - t)) * 255;
      } else out[i] = u * 255;
    }
  }
  return out;
}

export function mskMatteInBand(
  sam: ArrayLike<number>,
  matte: ArrayLike<number>,
  w: number,
  h: number,
  band: number,
): Uint8ClampedArray | null {
  const N = w * h;
  const hard = new Uint8Array(N);
  const inv = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    hard[i] = sam[i] > 127 ? 255 : 0;
    inv[i] = hard[i] ? 0 : 255;
  }
  const nearOut = _samDilateBinary(inv, w, h, band);
  const nearIn = _samDilateBinary(hard, w, h, band);
  const out = Uint8ClampedArray.from(sam);
  let core = 0;
  let agree = 0;
  for (let i = 0; i < N; i++) {
    if (hard[i] && !nearOut[i]) {
      core++;
      if (matte[i] > 127) agree++;
    }
  }
  if (!core || agree < core * 0.7) return null;
  for (let i = 0; i < N; i++) if (nearOut[i] && nearIn[i]) out[i] = matte[i];
  return out;
}

export function mskClipToBox<T extends Uint8Array | Uint8ClampedArray>(px: T, w: number, h: number, box: SceneBox): T {
  const mx = Math.max((box.x1 - box.x0) * 0.12, 0.02);
  const my = Math.max((box.y1 - box.y0) * 0.12, 0.02);
  const x0 = Math.max(0, Math.floor((box.x0 - mx) * w));
  const x1 = Math.min(w, Math.ceil((box.x1 + mx) * w));
  const y0 = Math.max(0, Math.floor((box.y0 - my) * h));
  const y1 = Math.min(h, Math.ceil((box.y1 + my) * h));
  for (let y = 0; y < h; y++) {
    const r = y * w;
    if (y < y0 || y >= y1) {
      px.fill(0, r, r + w);
      continue;
    }
    if (x0 > 0) px.fill(0, r, r + x0);
    if (x1 < w) px.fill(0, r + x1, r + w);
  }
  return px;
}

export function mskBoxSharpness(d: ArrayLike<number>, w: number, h: number, box: SceneBox): number {
  const bx0 = box.x0 + (box.x1 - box.x0) * 0.15;
  const bx1 = box.x1 - (box.x1 - box.x0) * 0.15;
  const by0 = box.y0 + (box.y1 - box.y0) * 0.15;
  const by1 = box.y1 - (box.y1 - box.y0) * 0.15;
  const x0 = Math.max(1, Math.floor(bx0 * w));
  const x1 = Math.min(w - 2, Math.ceil(bx1 * w));
  const y0 = Math.max(1, Math.floor(by0 * h));
  const y1 = Math.min(h - 2, Math.ceil(by1 * h));
  const L = (i: number) => 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
  let s = 0;
  let n = 0;
  let mean = 0;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      mean += L(y * w + x);
      n++;
    }
  }
  if (!n) return 0;
  mean /= n;
  let dev = 0;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const i = y * w + x;
      s += Math.abs(4 * L(i) - L(i - 1) - L(i + 1) - L(i - w) - L(i + w));
      dev += Math.abs(L(i) - mean);
    }
  }
  return s / n / (dev / n + 4);
}

export function mskFocusPick<T extends { kind: string; box: SceneBox }>(
  live: T[],
  sharp?: number[] | null,
): T[] {
  const area = (c: T) => (c.box.x1 - c.box.x0) * (c.box.y1 - c.box.y0);
  let pool = live.slice();
  if (Array.isArray(sharp) && sharp.length === live.length) {
    const mx = Math.max(...sharp);
    if (mx > 0) {
      const top = live[sharp.indexOf(mx)];
      const ta = area(top);
      const beside = (c: T) => {
        const r = area(c) / ta;
        return c.kind === top.kind && r >= 0.4 && r <= 2.5 && Math.abs(c.box.y1 - top.box.y1) <= 0.08;
      };
      const keep = live.filter((c, i) => sharp[i] >= mx * 0.5 || (sharp[i] >= mx * 0.3 && beside(c)));
      if (keep.length) pool = keep;
    }
  }
  const cut = (c: T) => c.box.y0 <= 0.01 || c.box.x0 <= 0.01 || c.box.x1 >= 0.99;
  if (pool.some((c) => !cut(c))) pool = pool.filter((c) => !cut(c));
  pool.sort((a, b) => area(b) - area(a));
  return pool.filter((c) => area(c) >= area(pool[0]) * 0.25);
}
