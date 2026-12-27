export type AspectRatioId =
  | 'as-shot'
  | 'free'
  | '1:1'
  | '4:5'
  | '3:2'
  | '4:3'
  | '16:9';

export type GridType = 'thirds' | 'golden' | 'center' | 'off';

export type CropOrientation = 'landscape' | 'portrait';

export type PrintMediumId =
  | 'auto'
  | 'kodak-2383'
  | 'kodak-endura'
  | 'fuji-3513'
  | 'linear-scan';

export type FilmFormatId = '8mm' | '16mm' | '35mm' | '65mm';

export type HslChannelId =
  | 'red'
  | 'orange'
  | 'yellow'
  | 'green'
  | 'aqua'
  | 'blue'
  | 'purple'
  | 'magenta';

export interface HslChannelValue {
  hue: number; // -50..50
  saturation: number; // -100..100
  luminance: number; // -100..100
  targetHue?: number; // [0..360) refined hue center (from eyedropper or spectrum drag)
  targetSat?: number; // [0..1]
  targetLum?: number; // [0..1]
  hex?: string;
  range?: number; // 14..60 degrees
}

export type HslAdjustments = Record<HslChannelId, HslChannelValue>;

export interface PointColorAdjustment {
  active: boolean;
  targetHue: number; // [0..360)
  targetSat: number; // [0..1]
  targetLum: number; // [0..1]
  hex: string;
  range: number; // 12..60 degrees
  hueShift: number; // -50..50
  satShift: number; // -100..100
  lumShift: number; // -100..100
}

export type CurveChannelId = 'rgb' | 'red' | 'green' | 'blue';

export interface CurvePoint {
  x: number; // 0..1
  y: number; // 0..1
}

export type ToneCurves = Record<CurveChannelId, CurvePoint[]>;

export interface ColorWheelValue {
  x: number; // -1..1
  y: number; // -1..1
  luma: number; // -50..50
}

export interface ColorWheels {
  lift: ColorWheelValue; // Shadows
  gamma: ColorWheelValue; // Midtones
  gain: ColorWheelValue; // Highlights
}

export interface BrushStrokePoint {
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  r: number; // normalized radius relative to min edge
}

export interface MaskLayer {
  id: string;
  name: string;
  type: 'radial' | 'linear' | 'brush';
  enabled: boolean;
  inverted: boolean;
  x: number; // 0..1
  y: number; // 0..1
  radiusX: number; // 0.05..0.9
  radiusY: number; // 0.05..0.9
  angle: number; // degrees for linear gradient
  feather: number; // 0..100
  brushSize: number; // 5..100 (for brush type)
  strokes?: BrushStrokePoint[];
  exposure: number; // -2..2
  contrast: number; // -100..100
  temperature: number; // -100..100
  highlights?: number; // -100..100
  shadows?: number; // -100..100
  saturation: number; // -100..100
}

export interface HealSpot {
  id: string;
  x: number; // 0..1
  y: number; // 0..1
  radius: number; // 0.008..0.08
  srcX: number; // 0..1
  srcY: number; // 0..1
  feather: number; // 0..100
}

export interface CropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CropState {
  rect: CropRect;
  aspectRatio: AspectRatioId;
  orientation: CropOrientation;
  grid: GridType;
  rotation: 0 | 90 | 180 | 270;
  straighten?: number; // -20..20 degrees (0.1° precision)
  flipX: boolean;
  flipY: boolean;
}

export interface ColorCopyGrade {
  active: boolean;
  sourceName: string;
  strength: number; // 0..100
  shadowShift: [number, number, number];
  midShift: [number, number, number];
  highlightShift: [number, number, number];
  contrastDelta: number;
  saturationDelta: number;
}

export interface EditState {
  lookId: string;
  lookStrength: number; // 0..100
  printMedium: PrintMediumId;
  filmFormat: FilmFormatId;
  pushPull: number; // -2..+2 EV
  filmDensity: number; // 0..100
  filmCompression: number; // 0..100
  halation: number; // 0..100
  bloom: number; // 0..100
  grain: number; // 0..100
  grainSize: number; // 1..3
  fade: number; // 0..100
  vignette: number; // -100..100
  lightLeak: number; // 0..100
  colorCopy: ColorCopyGrade;
  // Light
  exposure: number; // -2.0..2.0 EV
  contrast: number; // -100..100
  highlights: number; // -100..100
  shadows: number; // -100..100
  whites: number; // -100..100
  blacks: number; // -100..100
  // Color
  temperature: number; // -100..100
  tint: number; // -100..100
  vibrance: number; // -100..100
  saturation: number; // -100..100
  skinTone: number; // -100..100
  // Detail
  clarity: number; // -100..100
  texture: number; // -100..100
  dehaze: number; // -100..100
  sharpen: number; // 0..100
  denoise: number; // 0..100
  // Advanced
  curves: ToneCurves;
  hsl: HslAdjustments;
  pointColor: PointColorAdjustment;
  wheels: ColorWheels;
  masks: MaskLayer[];
  healSpots: HealSpot[];
  crop: CropState;
}

export type LookCategoryId = 'dehancer' | 'film' | 'cine' | 'color' | 'bw' | 'custom';

export interface FilmChemicalProfile {
  /** 3x3 spectral dye-coupler matrix applied in scene-linear light */
  colorMatrix: [
    number, number, number,
    number, number, number,
    number, number, number,
  ];
  /** Subtractive CMY dye density (0..1) */
  density: number;
  /** Scene-linear highlight compression knee (0..1) */
  compression: number;
  /** H&D shadow toe lift / floor (0..0.12) */
  toe: number;
  /** H&D midtone contrast gamma */
  gamma: number;
  /** H&D highlight shoulder roll-off (0..1) */
  shoulder: number;
  /** Per-channel shadow toe crossover [R, G, B] */
  channelToe?: [number, number, number];
  /** Per-channel highlight shoulder crossover [R, G, B] */
  channelShoulder?: [number, number, number];
  /** Default paired optical print medium */
  printMedium: Exclude<PrintMediumId, 'auto'>;
  /** Chromatic dye-cloud grain weight (0 = pure silver B&W, ~0.35 = color negative) */
  grainChroma: number;
  /** Base optical halation scatter when remjet is thin/removed (0..100) */
  baseHalation?: number;
  /** Optional panchromatic B&W spectral weighting [R, G, B] */
  bwWeights?: [number, number, number];
}

export interface FilmLook {
  id: string;
  lutKey?: string;
  name: string;
  shortName: string;
  category: LookCategoryId;
  stockSpec?: string;
  description: string;
  defaultPrint?: PrintMediumId;
  defaultHalation?: number;
  defaultGrain?: number;
  defaultBloom?: number;
  noRemjet?: boolean;
  chemistry?: FilmChemicalProfile;
  isUser?: boolean;
  /** Optional raw 33^3 RGB bytes (107811 bytes) persisted for imported .cube looks. */
  customLutBytes?: number[];
  /** Optional saved recipe edits for custom user looks. */
  recipeEdits?: Partial<EditState>;
}

export interface PhotoExif {
  camera?: string;
  lens?: string;
  focalLength?: string;
  aperture?: string;
  shutter?: string;
  iso?: string;
  date?: string;
}

export interface HistoryEntry {
  label: string;
  state: EditState;
  ts: number;
}

export interface HistoryState {
  entries: HistoryEntry[];
  index: number;
}

export interface PhotoRecord {
  id: string;
  name: string;
  width: number;
  height: number;
  createdAt: number;
  updatedAt: number;
  favourite: boolean;
  exported: boolean;
  trashedAt?: number;
  collection?: string;
  isSample?: boolean;
  sampleUrl?: string;
  isRaw?: boolean;
  isHeif?: boolean;
  rawFormat?: string;
  exif?: PhotoExif;
  edits: EditState;
  history?: HistoryState;
}

export interface HistogramData {
  r: Uint32Array;
  g: Uint32Array;
  b: Uint32Array;
  l: Uint32Array;
  max: number;
}

export type EditorTab = 'film' | 'effects' | 'fix' | 'colour' | 'crop';
