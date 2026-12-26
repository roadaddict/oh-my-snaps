export const SZ: number;
export const S2: number;
export const MSK_MAX: number;
export const CR_MAX_SAMPLES: number;
export const MSK_PREVIEW_RENDER_TOKEN: symbol;

export interface FxrMaskInput {
  id?: string;
  type: 'radial' | 'linear' | 'brush' | 'none';
  cx?: number;
  cy?: number;
  rx?: number;
  ry?: number;
  x0?: number;
  y0?: number;
  x1?: number;
  y1?: number;
  rot?: number;
  ar?: number;
  feather?: number;
  invert?: boolean;
  muted?: boolean;
  amount?: number;
  exp?: number;
  con?: number;
  temp?: number;
  sat?: number;
  tint?: number;
  hi?: number;
  sh?: number;
  wh?: number;
  bl?: number;
  tex?: number;
  clarity?: number;
  dehaze?: number;
  sharp?: number;
  crv?: [number, number][];
}

export interface FxrRenderParams {
  tonemap?: boolean;
  tonemapStyle?: number;
  lutKey?: string;
  lut?: boolean;
  lutMix?: number;
  print?: boolean;
  printMix?: number;
  input?: string;
  hlg?: { enabled: boolean; lw?: number };
  curves?: boolean;
  cdl?: boolean;
  cdlSOP?: {
    slope: [number, number, number];
    offset: [number, number, number];
    power: [number, number, number];
  };
  hsl?: boolean;
  masks?: FxrMaskInput[];
  adjust?: {
    enabled: boolean;
    exposure?: number;
    contrast?: number;
    highlights?: number;
    shadows?: number;
    whites?: number;
    blacks?: number;
    temp?: number;
    tint?: number;
    vibrance?: number;
    saturation?: number;
    sharpness?: number;
    sharpDetail?: number;
    sharpRadius?: number;
    sharpMask?: number;
    clarity?: number;
    texture?: number;
    skin?: number;
    dehaze?: number;
    hlMode?: string;
    wavelet?: { fine: number; small: number; medium: number; residual: number };
    drc?: { shadows: number; highlights: number };
    rtColour?: unknown;
  };
  filmNeg?: unknown;
  nr?: {
    luma: number;
    color: number;
    detail?: number;
    contrast?: number;
    colorDetail?: number;
    colorSmooth?: number;
    hlDesat?: number;
  };
  deconv?: { amount: number; radius?: number };
  filmMotion?: null;
  filmFrame?: null;
  lens?: {
    dist?: number;
    vig?: number;
    ca?: number;
    defringe?: number;
    pv?: number;
    ph?: number;
    rot?: number;
    scale?: number;
    asp?: number;
    ox?: number;
    oy?: number;
  };
  grain?: {
    enabled: boolean;
    amount: number;
    size: number;
    format: '8mm' | '16mm' | '35mm' | '65mm';
    chroma?: number;
  };
  artifacts?: {
    enabled: boolean;
    dust: number;
    scratch: number;
    leak: number;
    seed?: number;
    dustMode?: number;
  };
  halation?: {
    enabled: boolean;
    amount: number;
    radius: number;
    white?: boolean;
    noRemjet?: boolean;
    extreme?: boolean;
    protect?: number;
  };
  bloom?: {
    enabled: boolean;
    amount: number;
    threshold?: number;
    radius?: number;
  };
  vignette?: number;
  debug?: number;
}

export interface FxrRenderOpts {
  glowScale?: number;
  lutCache?: boolean;
  scOverride?: number;
  truncRefW?: number;
  seed?: number;
  previewOnly?: symbol;
  showSel?: number;
  showSelOpacity?: number;
  showSelOutline?: boolean;
  showSelMode?: number;
  showSelColor?: [number, number, number];
  hideMasks?: boolean;
}

export class FXR {
  cv: HTMLCanvasElement;
  gl: WebGL2RenderingContext | null;
  ok: boolean;
  imgW: number;
  imgH: number;
  constructor(canvas?: HTMLCanvasElement);
  setImage(img: HTMLCanvasElement | HTMLImageElement | ImageBitmap): void;
  setLUT(lut: Float32Array | null): void;
  setPrintLUT(lut: Float32Array | null): void;
  setHslLUT(data: Uint8Array): void;
  setCurveTex(data: Uint8Array): void;
  setMaskTex(data: Uint8Array, w: number, h: number): void;
  setMaskTex2(data: Uint8Array, w: number, h: number): void;
  render(params: FxrRenderParams, w: number, h: number, opts?: FxrRenderOpts): void;
  static CAL: {
    refWidth: number;
    grain: {
      formats: Record<string, { cellPx: number; scale: number }>;
    };
  };
  static GEO_IDENT: number[];
}

export function curveEval(pts: [number, number][]): (x: number) => number;
export function mskTexDims(w?: number, h?: number): { w: number; h: number };
export function bakeCurvesTex(
  curves: {
    rgb: [number, number][];
    red: [number, number][];
    green: [number, number][];
    blue: [number, number][];
  },
  fade?: number,
  compression?: number,
): Uint8Array;
