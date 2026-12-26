import { bakeDehancerLut33, type ChemicalPipelineOptions } from './dehancer/film-chemistry.ts';
import { bakeCurvesTex, SZ } from './fxr-webgl.js';
import type { EditState, FilmLook, PrintMediumId } from './types.ts';

const S2 = SZ * SZ;
const LUT_BYTE_LEN = SZ * SZ * SZ * 3; // 107811 bytes for 33^3 RGB8
const MEM_CACHE_MAX = 28;
const IDB_NAME = 'oms-luts-v2';
const IDB_STORE = 'luts';

const memCache = new Map<string, Float32Array>();
const inflight = new Map<string, Promise<Float32Array>>();

function li(r: number, g: number, b: number): number {
  return (r * S2 + g * SZ + b) * 3;
}

export function bytesToLut33(bytes: Uint8Array): Float32Array {
  const lut = new Float32Array(LUT_BYTE_LEN);
  let n = 0;
  // Matches Chroma-App binary .bin layout: b outer, g middle, r inner -> stored in li(r,g,b) order
  for (let b = 0; b < SZ; b++) {
    for (let g = 0; g < SZ; g++) {
      for (let r = 0; r < SZ; r++) {
        const i = li(r, g, b);
        lut[i] = bytes[n++] / 255;
        lut[i + 1] = bytes[n++] / 255;
        lut[i + 2] = bytes[n++] / 255;
      }
    }
  }
  return lut;
}

export function lut33ToBytes(lut: Float32Array): Uint8Array {
  const out = new Uint8Array(LUT_BYTE_LEN);
  let n = 0;
  for (let b = 0; b < SZ; b++) {
    for (let g = 0; g < SZ; g++) {
      for (let r = 0; r < SZ; r++) {
        const i = li(r, g, b);
        out[n++] = Math.max(0, Math.min(255, Math.round(lut[i] * 255)));
        out[n++] = Math.max(0, Math.min(255, Math.round(lut[i + 1] * 255)));
        out[n++] = Math.max(0, Math.min(255, Math.round(lut[i + 2] * 255)));
      }
    }
  }
  return out;
}

function openLutDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(IDB_STORE)) {
          req.result.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbGet(key: string): Promise<Uint8Array | null> {
  const db = await openLutDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => {
        const val = req.result;
        resolve(val instanceof Uint8Array && val.length === LUT_BYTE_LEN ? val : null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbPut(key: string, bytes: Uint8Array): Promise<void> {
  const db = await openLutDb();
  if (!db) return;
  try {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(bytes, key);
  } catch {
    // ignore quota errors
  }
}

function cacheLut(key: string, lut: Float32Array): Float32Array {
  memCache.set(key, lut);
  while (memCache.size > MEM_CACHE_MAX) {
    const first = memCache.keys().next().value;
    if (first) memCache.delete(first);
    else break;
  }
  return lut;
}

export async function loadBinaryLut(key: string): Promise<Float32Array> {
  const hit = memCache.get(key);
  if (hit) {
    memCache.delete(key);
    memCache.set(key, hit);
    return hit;
  }
  const existing = inflight.get(key);
  if (existing) return existing;

  const p = (async () => {
    const cachedBytes = await idbGet(key);
    if (cachedBytes) {
      return cacheLut(key, bytesToLut33(cachedBytes));
    }
    const res = await fetch(`./vendor/luts/${key}.bin`, { cache: 'force-cache' });
    if (!res.ok) throw new Error(`LUT "${key}" unavailable (${res.status})`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.length !== LUT_BYTE_LEN) {
      throw new Error(`LUT "${key}" size mismatch (${bytes.length})`);
    }
    void idbPut(key, bytes);
    return cacheLut(key, bytesToLut33(bytes));
  })().finally(() => {
    inflight.delete(key);
  });

  inflight.set(key, p);
  return p;
}

export function getPrintLutKey(medium: PrintMediumId, look?: FilmLook): string | null {
  const resolved: PrintMediumId = medium === 'auto' ? (look?.defaultPrint ?? 'linear-scan') : medium;
  if (resolved === 'kodak-2383') return 'kodak_print';
  if (resolved === 'fuji-3513') return 'fuji_print';
  if (resolved === 'kodak-endura') return 'portra_400_portra_endura';
  return null;
}

export async function loadLookLut(look: FilmLook, chemOpts?: ChemicalPipelineOptions): Promise<Float32Array | null> {
  if (look.chemistry) {
    return bakeDehancerLut33(look.id, look.chemistry, chemOpts);
  }
  if (look.customLutBytes && look.customLutBytes.length === LUT_BYTE_LEN) {
    const key = `user:${look.id}`;
    const hit = memCache.get(key);
    if (hit) return hit;
    return cacheLut(key, bytesToLut33(new Uint8Array(look.customLutBytes)));
  }
  if (!look.lutKey) return null;
  return loadBinaryLut(look.lutKey);
}

export function sampleLut33(lut: Float32Array, r: number, g: number, b: number): [number, number, number] {
  const maxIdx = SZ - 1;
  const rf = Math.max(0, Math.min(1, r)) * maxIdx;
  const gf = Math.max(0, Math.min(1, g)) * maxIdx;
  const bf = Math.max(0, Math.min(1, b)) * maxIdx;
  const r0 = rf | 0, g0 = gf | 0, b0 = bf | 0;
  const r1 = Math.min(maxIdx, r0 + 1), g1 = Math.min(maxIdx, g0 + 1), b1 = Math.min(maxIdx, b0 + 1);
  const dr = rf - r0, dg = gf - g0, db = bf - b0;

  const c000 = li(r0, g0, b0), c100 = li(r1, g0, b0);
  const c010 = li(r0, g1, b0), c110 = li(r1, g1, b0);
  const c001 = li(r0, g0, b1), c101 = li(r1, g0, b1);
  const c011 = li(r0, g1, b1), c111 = li(r1, g1, b1);

  const lerp = (a: number, b2: number, t: number) => a + (b2 - a) * t;
  const ch = (k: number) => {
    const c00 = lerp(lut[c000 + k], lut[c100 + k], dr);
    const c10 = lerp(lut[c010 + k], lut[c110 + k], dr);
    const c01 = lerp(lut[c001 + k], lut[c101 + k], dr);
    const c11 = lerp(lut[c011 + k], lut[c111 + k], dr);
    return lerp(lerp(c00, c10, dg), lerp(c01, c11, dg), db);
  };
  return [ch(0), ch(1), ch(2)];
}

export function applyLutToThumbPixels(src: Uint8ClampedArray, lut: Float32Array): Uint8ClampedArray {
  const out = new Uint8ClampedArray(src.length);
  for (let i = 0; i < src.length; i += 4) {
    const [r, g, b] = sampleLut33(lut, src[i] / 255, src[i + 1] / 255, src[i + 2] / 255);
    out[i] = Math.max(0, Math.min(255, (r * 255 + 0.5) | 0));
    out[i + 1] = Math.max(0, Math.min(255, (g * 255 + 0.5) | 0));
    out[i + 2] = Math.max(0, Math.min(255, (b * 255 + 0.5) | 0));
    out[i + 3] = src[i + 3];
  }
  return out;
}

export interface RecipeThumbOptions {
  baseLut?: Float32Array | null;
  isChemBase?: boolean;
  printLut?: Float32Array | null;
  printMix?: number;
}

function thumbWheelRgb(w?: { x: number; y: number }): [number, number, number] {
  if (!w) return [0, 0, 0];
  const k = 0.4;
  return [
    k * w.x,
    k * (w.x * -0.5 + w.y * 0.8660254),
    k * (w.x * -0.5 - w.y * 0.8660254),
  ];
}

/**
 * Pure-CPU thumbnail renderer for saved recipe presets and imported `.xmp` presets
 * (which carry `recipeEdits` instead of a standalone 3D LUT).
 */
export function applyRecipeToThumbPixels(
  src: Uint8ClampedArray,
  recipe: Partial<EditState>,
  opts: RecipeThumbOptions = {},
): Uint8ClampedArray {
  const cl01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
  const isChemBase = Boolean(opts.isChemBase);
  const exp = (recipe.exposure ?? 0) + (isChemBase ? 0 : (recipe.pushPull ?? 0) * 0.65);
  const expMul = Math.pow(2, exp);
  const contrastMul = 1 + (recipe.contrast ?? 0) / 160;
  const hi = (recipe.highlights ?? 0) / 100;
  const sh = (recipe.shadows ?? 0) / 100;
  const wh = (recipe.whites ?? 0) / 100;
  const bl = (recipe.blacks ?? 0) / 100;
  const hasTone = hi !== 0 || sh !== 0 || wh !== 0 || bl !== 0;

  const temp = recipe.temperature ?? 0;
  const tint = recipe.tint ?? 0;
  const rWb = 1 + temp * 0.0022 + tint * 0.0008;
  const gWb = 1 - tint * 0.0018;
  const bWb = 1 - temp * 0.0022 + tint * 0.0008;

  const ls = cl01((recipe.lookStrength ?? 100) / 100);
  const sat = (recipe.saturation ?? 0) / 100;
  const vib = (recipe.vibrance ?? 0) / 100;
  const printMix = cl01(opts.printMix ?? 1);
  const baseLut = opts.baseLut ?? null;
  const printLut = opts.printLut ?? null;

  const fade = recipe.fade ?? 0;
  const comp = isChemBase ? 0 : (recipe.filmCompression ?? 0);
  const c = recipe.curves;
  const curveChanged = Boolean(
    c &&
      (['rgb', 'red', 'green', 'blue'] as const).some(
        (ch) => c[ch] && (c[ch].length !== 2 || c[ch].some((p) => Math.abs(p.x - p.y) > 0.004)),
      ),
  );
  const toPairs = (arr?: readonly { x: number; y: number }[]): [number, number][] =>
    arr && arr.length >= 2 ? arr.map((p) => [p.x, p.y]) : [[0, 0], [1, 1]];
  const curveTex =
    curveChanged || fade > 0 || comp > 0
      ? bakeCurvesTex(
          {
            rgb: toPairs(c?.rgb),
            red: toPairs(c?.red),
            green: toPairs(c?.green),
            blue: toPairs(c?.blue),
          },
          fade,
          comp,
        )
      : null;

  const wLift = recipe.wheels?.lift;
  const wGamma = recipe.wheels?.gamma;
  const wGain = recipe.wheels?.gain;
  const liftRgb = thumbWheelRgb(wLift);
  const gammaRgb = thumbWheelRgb(wGamma);
  const gainRgb = thumbWheelRgb(wGain);
  const offset: [number, number, number] = [
    liftRgb[0] + ((wLift?.luma ?? 0) / 100) * 0.25,
    liftRgb[1] + ((wLift?.luma ?? 0) / 100) * 0.25,
    liftRgb[2] + ((wLift?.luma ?? 0) / 100) * 0.25,
  ];
  const slope: [number, number, number] = [
    1 + gainRgb[0] + ((wGain?.luma ?? 0) / 100) * 0.9,
    1 + gainRgb[1] + ((wGain?.luma ?? 0) / 100) * 0.9,
    1 + gainRgb[2] + ((wGain?.luma ?? 0) / 100) * 0.9,
  ];
  const power: [number, number, number] = [
    1 / Math.max(0.05, 1 + gammaRgb[0] + ((wGamma?.luma ?? 0) / 100) * 0.9),
    1 / Math.max(0.05, 1 + gammaRgb[1] + ((wGamma?.luma ?? 0) / 100) * 0.9),
    1 / Math.max(0.05, 1 + gammaRgb[2] + ((wGamma?.luma ?? 0) / 100) * 0.9),
  ];
  const wheelsActive =
    Math.abs(offset[0]) > 1e-4 || Math.abs(offset[1]) > 1e-4 || Math.abs(offset[2]) > 1e-4 ||
    Math.abs(slope[0] - 1) > 1e-4 || Math.abs(slope[1] - 1) > 1e-4 || Math.abs(slope[2] - 1) > 1e-4 ||
    Math.abs(power[0] - 1) > 1e-4 || Math.abs(power[1] - 1) > 1e-4 || Math.abs(power[2] - 1) > 1e-4;

  const out = new Uint8ClampedArray(src.length);
  for (let i = 0; i < src.length; i += 4) {
    let r = src[i] / 255;
    let g = src[i + 1] / 255;
    let b = src[i + 2] / 255;

    if (expMul !== 1 || rWb !== 1 || gWb !== 1 || bWb !== 1) {
      r = cl01(r * expMul * rWb);
      g = cl01(g * expMul * gWb);
      b = cl01(b * expMul * bWb);
    }

    if (contrastMul !== 1) {
      r = cl01((r - 0.5) * contrastMul + 0.5);
      g = cl01((g - 0.5) * contrastMul + 0.5);
      b = cl01((b - 0.5) * contrastMul + 0.5);
    }

    if (hasTone) {
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const invL = 1 - lum;
      const shW = invL * invL;
      const hiW = lum * lum;
      const d = sh * 0.28 * shW + hi * 0.28 * hiW + bl * 0.22 * shW * shW + wh * 0.22 * hiW * hiW;
      r = cl01(r + d);
      g = cl01(g + d);
      b = cl01(b + d);
    }

    if (baseLut && ls > 0.001) {
      const [lr, lg, lb] = sampleLut33(baseLut, r, g, b);
      r = r + (lr - r) * ls;
      g = g + (lg - g) * ls;
      b = b + (lb - b) * ls;
    }

    if (curveTex) {
      r = curveTex[((r * 255 + 0.5) | 0) * 4] / 255;
      g = curveTex[((g * 255 + 0.5) | 0) * 4 + 1] / 255;
      b = curveTex[((b * 255 + 0.5) | 0) * 4 + 2] / 255;
    }

    if (wheelsActive) {
      r = Math.pow(cl01(r * slope[0] + offset[0]), power[0]);
      g = Math.pow(cl01(g * slope[1] + offset[1]), power[1]);
      b = Math.pow(cl01(b * slope[2] + offset[2]), power[2]);
    }

    if (printLut && printMix > 0.001) {
      const [pr, pg, pb] = sampleLut33(printLut, r, g, b);
      r = r + (pr - r) * printMix;
      g = g + (pg - g) * printMix;
      b = b + (pb - b) * printMix;
    }

    if (sat !== 0 || vib !== 0) {
      const sl = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      if (sat !== 0) {
        const sMul = 1 + sat;
        r = sl + (r - sl) * sMul;
        g = sl + (g - sl) * sMul;
        b = sl + (b - sl) * sMul;
      }
      if (vib !== 0) {
        const mx = Math.max(r, g, b);
        const mn = Math.min(r, g, b);
        const ssv = mx > 0 ? (mx - mn) / mx : 0;
        const vMul = 1 + vib * (1 - ssv);
        r = sl + (r - sl) * vMul;
        g = sl + (g - sl) * vMul;
        b = sl + (b - sl) * vMul;
      }
      r = cl01(r);
      g = cl01(g);
      b = cl01(b);
    }

    out[i] = Math.max(0, Math.min(255, (r * 255 + 0.5) | 0));
    out[i + 1] = Math.max(0, Math.min(255, (g * 255 + 0.5) | 0));
    out[i + 2] = Math.max(0, Math.min(255, (b * 255 + 0.5) | 0));
    out[i + 3] = src[i + 3];
  }
  return out;
}

/** Parse a `.cube` 3D LUT text file and resample cleanly onto a 33^3 Float32Array. */
export function parseCubeLut(text: string): { title: string; lut: Float32Array } {
  let title = '';
  let size = 0;
  const vals: number[] = [];

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    if (line.startsWith('TITLE')) {
      title = line.replace(/^TITLE\s+/, '').replace(/^["']|["']$/g, '').trim();
      continue;
    }
    if (line.startsWith('LUT_3D_SIZE')) {
      size = parseInt(line.split(/\s+/)[1], 10);
      continue;
    }
    if (/^(DOMAIN_|LUT_1D_|LUT_3D_INPUT)/.test(line)) continue;
    const parts = line.split(/\s+/);
    if (parts.length >= 3) {
      const r = parseFloat(parts[0]);
      const g = parseFloat(parts[1]);
      const b = parseFloat(parts[2]);
      if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
        vals.push(r, g, b);
      }
    }
  }

  if (size < 2 || vals.length < size * size * size * 3) {
    throw new Error('Invalid .cube 3D LUT file');
  }

  const sMax = size - 1;
  const sampleSrc = (rf: number, gf: number, bf: number, ch: number) => {
    const r0 = Math.floor(rf), g0 = Math.floor(gf), b0 = Math.floor(bf);
    const r1 = Math.min(sMax, r0 + 1), g1 = Math.min(sMax, g0 + 1), b1 = Math.min(sMax, b0 + 1);
    const dr = rf - r0, dg = gf - g0, db = bf - b0;
    const at = (r: number, g: number, b: number) => vals[((b * size + g) * size + r) * 3 + ch];
    const l = (a: number, b2: number, t: number) => a + (b2 - a) * t;
    const c00 = l(at(r0, g0, b0), at(r1, g0, b0), dr);
    const c10 = l(at(r0, g1, b0), at(r1, g1, b0), dr);
    const c01 = l(at(r0, g0, b1), at(r1, g0, b1), dr);
    const c11 = l(at(r0, g1, b1), at(r1, g1, b1), dr);
    return l(l(c00, c10, dg), l(c01, c11, dg), db);
  };

  const out = new Float32Array(LUT_BYTE_LEN);
  const dstMax = SZ - 1;
  for (let r = 0; r < SZ; r++) {
    for (let g = 0; g < SZ; g++) {
      for (let b = 0; b < SZ; b++) {
        const i = li(r, g, b);
        const rf = (r / dstMax) * sMax;
        const gf = (g / dstMax) * sMax;
        const bf = (b / dstMax) * sMax;
        out[i] = Math.max(0, Math.min(1, sampleSrc(rf, gf, bf, 0)));
        out[i + 1] = Math.max(0, Math.min(1, sampleSrc(rf, gf, bf, 1)));
        out[i + 2] = Math.max(0, Math.min(1, sampleSrc(rf, gf, bf, 2)));
      }
    }
  }
  return { title, lut: out };
}

/** Parse Adobe Lightroom `.xmp` preset XML into a partial `EditState` recipe. */
export function parseXmpPreset(text: string, fallbackName: string): FilmLook {
  const num = (attr: string): number | undefined => {
    const m = text.match(new RegExp(`crs:${attr}\\s*=\\s*"([^"]+)"`));
    if (!m) return undefined;
    const v = parseFloat(m[1]);
    return Number.isFinite(v) ? v : undefined;
  };
  const titleMatch = text.match(/<crs:Name>[\s\S]*?<rdf:li[^>]*>([^<]+)<\/rdf:li>/i);
  const name = (titleMatch?.[1] || fallbackName.replace(/\.xmp$/i, '')).trim();
  const shortName = name.length > 14 ? name.slice(0, 12).trim() + '…' : name;

  return {
    id: `user-xmp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name,
    shortName,
    category: 'custom',
    stockSpec: 'XMP Preset',
    description: `Imported Lightroom preset (${fallbackName}).`,
    isUser: true,
    recipeEdits: {
      exposure: num('Exposure2012') ?? 0,
      contrast: num('Contrast2012') ?? 0,
      highlights: num('Highlights2012') ?? 0,
      shadows: num('Shadows2012') ?? 0,
      whites: num('Whites2012') ?? 0,
      blacks: num('Blacks2012') ?? 0,
      vibrance: num('Vibrance') ?? 0,
      saturation: num('Saturation') ?? 0,
      clarity: Math.max(-100, Math.min(100, Math.round((num('Clarity2012') ?? 0) + (num('Texture') ?? 0) * 0.55))),
      texture: 0,
      dehaze: num('Dehaze') ?? 0,
      grain: num('GrainAmount') ?? 0,
      sharpen: num('Sharpness') ?? 0,
    },
  };
}
