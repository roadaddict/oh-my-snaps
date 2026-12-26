import { SZ } from '../fxr-webgl.js';
import type { EditState, FilmChemicalProfile, FilmFormatId, FilmLook, PrintMediumId } from '../types.ts';

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

// Precomputed exact sRGB <-> Scene-Linear lookup tables for fast real-time baking
const SRGB_TO_LIN_256 = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const s = i / 255;
  SRGB_TO_LIN_256[i] = s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

const LIN_TO_SRGB_SIZE = 2048;
const LIN_TO_SRGB_LUT = new Float32Array(LIN_TO_SRGB_SIZE + 1);
for (let i = 0; i <= LIN_TO_SRGB_SIZE; i++) {
  const l = i / LIN_TO_SRGB_SIZE;
  LIN_TO_SRGB_LUT[i] =
    l <= 0.0031308 ? l * 12.92 : 1.055 * Math.pow(l, 1 / 2.4) - 0.055;
}

export function srgbToLinear(s: number): number {
  const c = clamp01(s);
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

export function linearToSrgb(l: number): number {
  const c = clamp01(l);
  const idx = Math.round(c * LIN_TO_SRGB_SIZE);
  return LIN_TO_SRGB_LUT[idx];
}

export function srgbByteToLinear(byte: number): number {
  return SRGB_TO_LIN_256[Math.max(0, Math.min(255, byte | 0))];
}

/**
 * Dehancer-style Highlight Film Compression:
 * Softly compresses bright scene-linear energy above a knee threshold so bright skies
 * and sunlit skin retain rich hue and creamy roll-off instead of hard digital clipping.
 */
export function applyFilmCompression(v: number, compression: number): number {
  if (compression <= 0.001 || v <= 0.45) return Math.max(0, v);
  const knee = 0.45;
  const excess = v - knee;
  const range = 1 - knee;
  const compressed = knee + (excess * range) / (excess * compression * 1.15 + range);
  return clamp01(compressed);
}

/**
 * Hurter-Driffield (H&D) characteristic sensitometric curve:
 * Combines smooth shadow toe compression, midtone film gamma, and silky highlight shoulder roll-off.
 */
export function evaluateHDCurve(
  x: number,
  toe: number,
  gamma: number,
  shoulder: number,
): number {
  const c = clamp01(x);
  const pivot = 0.46;
  let y: number;
  if (c <= 0.00001) {
    y = 0;
  } else {
    y = pivot * Math.pow(c / pivot, gamma);
  }

  const sh = clamp01(shoulder);
  if (sh > 0.001 && y > 0.56) {
    const knee = 0.56;
    const ceiling = 1 - sh * 0.12;
    const range = Math.max(0.05, ceiling - knee);
    const excess = y - knee;
    const soft = knee + (range * excess) / (excess + range);
    y = clamp01(y) * (1 - sh) + soft * sh;
  } else {
    y = clamp01(y);
  }

  const toeFloor = clamp01(toe);
  y = toeFloor + y * (1 - toeFloor);

  return clamp01(y);
}

/**
 * Subtractive CMY Film Dye Density:
 * Real analog dyes absorb light, lowering luminance gracefully as chromatic saturation increases.
 */
export function applySubtractiveDensity(
  r: number,
  g: number,
  b: number,
  density: number,
): [number, number, number] {
  if (density <= 0.001) return [r, g, b];
  const maxC = Math.max(r, g, b);
  const minC = Math.min(r, g, b);
  const chroma = maxC - minC;
  if (chroma <= 0.0005) return [r, g, b];

  const sat = maxC > 0.0001 ? chroma / maxC : 0;
  const lumaDrop = 1 - density * 0.34 * Math.pow(sat, 1.25) * (0.35 + 0.65 * maxC);
  const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const purity = 1 + density * 0.18 * (1 - sat * 0.45);
  const nr = (luma + (r - luma) * purity) * lumaDrop;
  const ng = (luma + (g - luma) * purity) * lumaDrop;
  const nb = (luma + (b - luma) * purity) * lumaDrop;
  return [clamp01(nr), clamp01(ng), clamp01(nb)];
}

/**
 * Applies a 3x3 spectral dye-coupler matrix in scene-linear light.
 */
export function applyColorMatrix(
  r: number,
  g: number,
  b: number,
  m: FilmChemicalProfile['colorMatrix'],
): [number, number, number] {
  return [
    Math.max(0, m[0] * r + m[1] * g + m[2] * b),
    Math.max(0, m[3] * r + m[4] * g + m[5] * b),
    Math.max(0, m[6] * r + m[7] * g + m[8] * b),
  ];
}

export interface PrintMediumSpec {
  id: Exclude<PrintMediumId, 'auto'>;
  name: string;
  shortName: string;
  gamma: number;
  toe: number;
  shoulder: number;
  densityBoost: number;
  shadowSplit: [number, number, number];
  highlightSplit: [number, number, number];
}

export const PRINT_MEDIUMS: Record<Exclude<PrintMediumId, 'auto'>, PrintMediumSpec> = {
  'kodak-2383': {
    id: 'kodak-2383',
    name: 'Kodak 2383 Print',
    shortName: '2383',
    gamma: 1.14,
    toe: 0.014,
    shoulder: 0.22,
    densityBoost: 0.22,
    shadowSplit: [-0.038, 0.012, 0.034],
    highlightSplit: [0.036, 0.015, -0.028],
  },
  'kodak-endura': {
    id: 'kodak-endura',
    name: 'Kodak Endura Paper',
    shortName: 'Endura',
    gamma: 1.04,
    toe: 0.018,
    shoulder: 0.16,
    densityBoost: 0.1,
    shadowSplit: [0.008, 0.003, -0.008],
    highlightSplit: [0.018, 0.01, -0.01],
  },
  'fuji-3513': {
    id: 'fuji-3513',
    name: 'Fujifilm 3513 Print',
    shortName: '3513',
    gamma: 1.1,
    toe: 0.022,
    shoulder: 0.2,
    densityBoost: 0.16,
    shadowSplit: [-0.026, 0.02, 0.018],
    highlightSplit: [0.02, 0.006, -0.018],
  },
  'linear-scan': {
    id: 'linear-scan',
    name: 'Linear Negative Scan',
    shortName: 'Scan',
    gamma: 0.96,
    toe: 0.026,
    shoulder: 0.12,
    densityBoost: 0,
    shadowSplit: [0, 0, 0],
    highlightSplit: [0, 0, 0],
  },
};

export interface ChemicalPipelineOptions {
  filmPush?: number;
  colorDensity?: number;
  filmCompression?: number;
  printMediumOverride?: PrintMediumId;
}

/**
 * Evaluates Stages 1-5 of the Dehancer photochemical pixel pipeline (negative emulsion only,
 * before optical print paper/film stage):
 * 1. sRGB -> Scene-Linear + Developer Push/Pull
 * 2. 3x3 Spectral Dye-Coupler Matrix (blended by lookStrength)
 * 3. Film Highlight Compression
 * 4. Linear -> Display log-like space + Subtractive CMY Color Density
 * 5. Per-channel H&D Characteristic Curve (toe / gamma / shoulder + crossover) + panchromatic B&W weights
 */
export function processNegativePixel(
  rIn: number,
  gIn: number,
  bIn: number,
  profile: FilmChemicalProfile | null,
  lookStrength: number,
  options: ChemicalPipelineOptions = {},
): [number, number, number] {
  const push = options.filmPush ?? 0;
  const userDensity = clamp01((options.colorDensity ?? 0) / 100);
  const userComp = clamp01((options.filmCompression ?? 0) / 100);
  const ls = clamp01(lookStrength);

  const hasProfile = Boolean(profile && ls > 0.001);

  if (
    !hasProfile &&
    Math.abs(push) < 0.005 &&
    userDensity < 0.005 &&
    userComp < 0.005
  ) {
    return [rIn, gIn, bIn];
  }

  // Stage 1: Scene-Linear conversion + Developer Push/Pull
  const pushExp = Math.pow(2, push * 0.65);
  let lr = srgbToLinear(rIn) * pushExp;
  let lg = srgbToLinear(gIn) * pushExp;
  let lb = srgbToLinear(bIn) * pushExp;

  // Stage 2: 3x3 Spectral Dye-Coupler Matrix (linear light)
  if (hasProfile && profile) {
    const [mr, mg, mb] = applyColorMatrix(lr, lg, lb, profile.colorMatrix);
    lr = lr * (1 - ls) + mr * ls;
    lg = lg * (1 - ls) + mg * ls;
    lb = lb * (1 - ls) + mb * ls;
  }

  // Stage 3: Film Highlight Compression (scene-linear soft knee)
  const totalComp = clamp01((hasProfile && profile ? profile.compression * ls : 0) + userComp);
  if (totalComp > 0.005) {
    lr = applyFilmCompression(lr, totalComp);
    lg = applyFilmCompression(lg, totalComp);
    lb = applyFilmCompression(lb, totalComp);
  }

  // Convert to photographic print space
  let r = linearToSrgb(lr);
  let g = linearToSrgb(lg);
  let b = linearToSrgb(lb);

  // Panchromatic silver-halide emulsion weighting for B&W stocks
  if (hasProfile && profile?.bwWeights) {
    const [wr, wg, wb] = profile.bwWeights;
    const mono = clamp01(r * wr + g * wg + b * wb);
    r = r * (1 - ls) + mono * ls;
    g = g * (1 - ls) + mono * ls;
    b = b * (1 - ls) + mono * ls;
  }

  // Stage 4: Subtractive CMY Dye Density (negative only)
  const totalDensity = clamp01(
    (hasProfile && profile ? profile.density * ls : 0) + userDensity * 0.85,
  );
  if (totalDensity > 0.005) {
    [r, g, b] = applySubtractiveDensity(r, g, b, totalDensity);
  }

  // Stage 5: Per-channel H&D Characteristic Sensitometric Curve + Developer Push Gamma
  const pushGammaDelta = push * 0.14;
  const baseGamma =
    1 +
    (hasProfile && profile ? (profile.gamma - 1) * ls : 0) +
    pushGammaDelta;
  const baseToe = hasProfile && profile ? profile.toe * ls : 0;
  const baseShoulder = hasProfile && profile ? profile.shoulder * ls : 0;

  const chToe = hasProfile && profile?.channelToe ? profile.channelToe : [0, 0, 0];
  const chSh = hasProfile && profile?.channelShoulder ? profile.channelShoulder : [0, 0, 0];

  if (
    Math.abs(baseGamma - 1) > 0.003 ||
    baseToe > 0.002 ||
    baseShoulder > 0.002 ||
    chToe[0] !== 0 ||
    chToe[1] !== 0 ||
    chToe[2] !== 0
  ) {
    r = evaluateHDCurve(r, Math.max(0, baseToe + chToe[0] * ls), baseGamma, Math.max(0, baseShoulder + chSh[0] * ls));
    g = evaluateHDCurve(g, Math.max(0, baseToe + chToe[1] * ls), baseGamma, Math.max(0, baseShoulder + chSh[1] * ls));
    b = evaluateHDCurve(b, Math.max(0, baseToe + chToe[2] * ls), baseGamma, Math.max(0, baseShoulder + chSh[2] * ls));
  }

  return [r, g, b];
}

/**
 * Evaluates Stage 6 optical print paper / print film transformation only:
 * print dye density boost, print H&D characteristic curve, and shadow/highlight split tinting.
 * Designed to run AFTER negative grain/halation so the print stock modulates grain authentically.
 */
export function processPrintMediumPixel(
  rIn: number,
  gIn: number,
  bIn: number,
  printId: Exclude<PrintMediumId, 'auto'>,
  weight = 1,
): [number, number, number] {
  const w = clamp01(weight);
  if (w <= 0.005) return [clamp01(rIn), clamp01(gIn), clamp01(bIn)];

  const printSpec = PRINT_MEDIUMS[printId];
  let r = clamp01(rIn);
  let g = clamp01(gIn);
  let b = clamp01(bIn);

  const pDensity = clamp01(printSpec.densityBoost * w * 0.55);
  if (pDensity > 0.005) {
    [r, g, b] = applySubtractiveDensity(r, g, b, pDensity);
  }

  const pGamma = 1 + (printSpec.gamma - 1) * w * 0.65;
  const pToe = printSpec.toe * w * 0.5;
  const pShoulder = printSpec.shoulder * w * 0.5;
  if (Math.abs(pGamma - 1) > 0.003 || pToe > 0.002 || pShoulder > 0.002) {
    r = evaluateHDCurve(r, pToe, pGamma, pShoulder);
    g = evaluateHDCurve(g, pToe, pGamma, pShoulder);
    b = evaluateHDCurve(b, pToe, pGamma, pShoulder);
  }

  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const shW = (1 - lum) * (1 - lum) * w;
  const hiW = lum * lum * w;
  r = clamp01(r + printSpec.shadowSplit[0] * shW + printSpec.highlightSplit[0] * hiW);
  g = clamp01(g + printSpec.shadowSplit[1] * shW + printSpec.highlightSplit[1] * hiW);
  b = clamp01(b + printSpec.shadowSplit[2] * shW + printSpec.highlightSplit[2] * hiW);

  return [r, g, b];
}

/**
 * Evaluates the full 6-stage Dehancer photochemical pixel pipeline for one sRGB pixel [0..1]
 * by composing negative Stages 1-5 with optical print Stage 6.
 */
export function processChemicalPixel(
  rIn: number,
  gIn: number,
  bIn: number,
  profile: FilmChemicalProfile | null,
  lookStrength: number,
  options: ChemicalPipelineOptions = {},
): [number, number, number] {
  const ls = clamp01(lookStrength);
  const hasProfile = Boolean(profile && ls > 0.001);
  const printOverride = options.printMediumOverride ?? 'auto';
  const activePrintId: Exclude<PrintMediumId, 'auto'> | null =
    printOverride !== 'auto'
      ? printOverride
      : hasProfile && profile
        ? profile.printMedium
        : null;

  const [nr, ng, nb] = processNegativePixel(rIn, gIn, bIn, profile, lookStrength, options);
  if (!activePrintId) return [nr, ng, nb];

  const printWeight = printOverride !== 'auto' ? 1 : ls;
  return processPrintMediumPixel(nr, ng, nb, activePrintId, printWeight);
}

/**
 * Luminance-weighted silver-halide grain response curve:
 * Peaks naturally in upper-shadows & midtones (~0.42), tapering off in deep D-min blacks & clipped highlights.
 */
export function silverHalideLuminanceWeight(lumNorm: number): number {
  const l = clamp01(lumNorm);
  return clamp01(Math.pow(l, 0.72) * Math.pow(1 - l, 0.95) * 3.15);
}

export interface ResolvedGrainParams {
  enabled: boolean;
  amount: number;
  size: number;
  format: FilmFormatId;
  chroma: number;
}

export function grainFormatFromSize(size: number): FilmFormatId {
  if (size <= 1.1) return '65mm';
  if (size <= 1.7) return '35mm';
  if (size <= 2.4) return '16mm';
  return '8mm';
}

/**
 * Resolves stock-specific grain chromaticity, intensity, and clump size coupled smoothly
 * to developer Push/Pull (-2..+2 EV) without discrete film-format step jumps.
 */
export function resolveFilmGrainParams(
  edits: Pick<EditState, 'grain' | 'grainSize' | 'pushPull' | 'lookStrength'>,
  look: FilmLook,
): ResolvedGrainParams {
  const chroma = look.chemistry
    ? clamp01(look.chemistry.grainChroma / 0.34)
    : look.category === 'bw'
      ? 0
      : 1;
  const baseAmount = look.chemistry
    ? Math.max(edits.grain, (look.defaultGrain ?? 0) * clamp01(edits.lookStrength / 100))
    : edits.grain;
  const format = grainFormatFromSize(edits.grainSize);

  if (baseAmount <= 0) {
    return {
      enabled: false,
      amount: 0,
      size: edits.grainSize * 3.33,
      format,
      chroma,
    };
  }

  const push = Math.max(-2, Math.min(2, edits.pushPull || 0));
  const amount = Math.max(0, Math.min(100, baseAmount * Math.pow(1.22, push)));
  const size = Math.max(2.0, Math.min(14.0, edits.grainSize * 3.33 * Math.pow(1.14, push)));
  return { enabled: amount > 0, amount, size, format, chroma };
}

// LRU caches for baked 33^3 Dehancer LUTs (each ~430KB Float32Array)
const BAKED_CACHE_MAX = 24;
const bakedCache = new Map<string, Float32Array>();
const printLutCache = new Map<Exclude<PrintMediumId, 'auto'>, Float32Array>();
const S2 = SZ * SZ;

/**
 * Bakes the full 6-stage Dehancer photochemical pipeline into a 33^3 Float32Array LUT
 * packed in FXR's exact li(r, g, b) = (r * 1089 + g * 33 + b) * 3 layout.
 * Used for single-LUT callers (Look thumbnails).
 */
export function bakeDehancerLut33(
  profileId: string,
  profile: FilmChemicalProfile,
  options: ChemicalPipelineOptions = {},
): Float32Array {
  const push = Number((options.filmPush ?? 0).toFixed(2));
  const density = Math.round(options.colorDensity ?? 0);
  const comp = Math.round(options.filmCompression ?? 0);
  const pm = options.printMediumOverride ?? 'auto';
  const cacheKey = `${profileId}|${pm}|${push}|${density}|${comp}`;

  const hit = bakedCache.get(cacheKey);
  if (hit) {
    bakedCache.delete(cacheKey);
    bakedCache.set(cacheKey, hit);
    return hit;
  }

  const lut = new Float32Array(SZ * SZ * SZ * 3);
  const inv = 1 / (SZ - 1);
  const opts: ChemicalPipelineOptions = {
    filmPush: push,
    colorDensity: density,
    filmCompression: comp,
    printMediumOverride: pm,
  };

  for (let r = 0; r < SZ; r++) {
    const rf = r * inv;
    for (let g = 0; g < SZ; g++) {
      const gf = g * inv;
      for (let b = 0; b < SZ; b++) {
        const bf = b * inv;
        const [or, og, ob] = processChemicalPixel(rf, gf, bf, profile, 1, opts);
        const i = (r * S2 + g * SZ + b) * 3;
        lut[i] = or;
        lut[i + 1] = og;
        lut[i + 2] = ob;
      }
    }
  }

  bakedCache.set(cacheKey, lut);
  while (bakedCache.size > BAKED_CACHE_MAX) {
    const first = bakedCache.keys().next().value;
    if (first) bakedCache.delete(first);
    else break;
  }
  return lut;
}

/**
 * Bakes ONLY Stages 1-5 (negative emulsion, excluding optical print medium) into a 33^3 Float32Array LUT
 * so WebGL2 can apply halation, bloom, and film grain BEFORE the Stage 6 optical print LUT.
 */
export function bakeDehancerNegativeLut33(
  profileId: string,
  profile: FilmChemicalProfile,
  options: ChemicalPipelineOptions = {},
): Float32Array {
  const push = Number((options.filmPush ?? 0).toFixed(2));
  const density = Math.round(options.colorDensity ?? 0);
  const comp = Math.round(options.filmCompression ?? 0);
  const cacheKey = `${profileId}|neg|${push}|${density}|${comp}`;

  const hit = bakedCache.get(cacheKey);
  if (hit) {
    bakedCache.delete(cacheKey);
    bakedCache.set(cacheKey, hit);
    return hit;
  }

  const lut = new Float32Array(SZ * SZ * SZ * 3);
  const inv = 1 / (SZ - 1);
  const opts: ChemicalPipelineOptions = {
    filmPush: push,
    colorDensity: density,
    filmCompression: comp,
  };

  for (let r = 0; r < SZ; r++) {
    const rf = r * inv;
    for (let g = 0; g < SZ; g++) {
      const gf = g * inv;
      for (let b = 0; b < SZ; b++) {
        const bf = b * inv;
        const [or, og, ob] = processNegativePixel(rf, gf, bf, profile, 1, opts);
        const i = (r * S2 + g * SZ + b) * 3;
        lut[i] = or;
        lut[i + 1] = og;
        lut[i + 2] = ob;
      }
    }
  }

  bakedCache.set(cacheKey, lut);
  while (bakedCache.size > BAKED_CACHE_MAX) {
    const first = bakedCache.keys().next().value;
    if (first) bakedCache.delete(first);
    else break;
  }
  return lut;
}

/**
 * Bakes Stage 6 optical print medium (Kodak 2383 / Endura / Fuji 3513 / Linear Scan)
 * into a dedicated cached 33^3 Float32Array LUT (max 4 entries, never evicted by negative LUTs).
 */
export function bakePrintMediumLut33(
  printId: Exclude<PrintMediumId, 'auto'>,
): Float32Array {
  const hit = printLutCache.get(printId);
  if (hit) return hit;

  const lut = new Float32Array(SZ * SZ * SZ * 3);
  const inv = 1 / (SZ - 1);
  for (let r = 0; r < SZ; r++) {
    const rf = r * inv;
    for (let g = 0; g < SZ; g++) {
      const gf = g * inv;
      for (let b = 0; b < SZ; b++) {
        const bf = b * inv;
        const [or, og, ob] = processPrintMediumPixel(rf, gf, bf, printId, 1);
        const i = (r * S2 + g * SZ + b) * 3;
        lut[i] = or;
        lut[i + 1] = og;
        lut[i + 2] = ob;
      }
    }
  }

  printLutCache.set(printId, lut);
  return lut;
}
