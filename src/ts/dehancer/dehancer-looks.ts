/**
 * Dedicated Dehancer photochemical film stock registry + curated zero-duplicate
 * look catalog.
 *
 * All stocks map directly to calibrated 33^3 binary LUTs already shipped in
 * `vendor/luts/<key>.bin` and rendered on the GPU by WebGL2 (`FXR`). Existing
 * `.bin` files and `LUT_META` keys stay intact so legacy recipes always load.
 */

export interface DehancerLookSpec {
  readonly key: string;
  readonly label: string;
  readonly shortName: string;
  readonly stockSpec: string;
  readonly description: string;
}

export interface CuratedLookEntry {
  readonly key: string;
  readonly label: string;
}

export interface CuratedLookCategory {
  readonly name: string;
  readonly looks: readonly CuratedLookEntry[];
}

export const DEHANCER_LOOKS: readonly DehancerLookSpec[] = [
  {
    key: 'kodak_vision3_500t',
    label: 'Kodak Vision3 500T',
    shortName: '500T',
    stockSpec: 'ECN-2 · 2383',
    description: 'Tungsten cinema negative with cool shadows and rich halation.',
  },
  {
    key: 'kodak_vision3_250d',
    label: 'Kodak Vision3 250D',
    shortName: '250D',
    stockSpec: 'ECN-2 · 2383',
    description: 'Daylight cinema negative with wide latitude and balanced skin.',
  },
  {
    key: 'kodak_portra_400',
    label: 'Kodak Portra 400',
    shortName: 'Portra 400',
    stockSpec: 'C-41 · Endura',
    description: 'Warm, luminous portrait negative with soft highlight roll-off.',
  },
  {
    key: 'kodak_gold_200',
    label: 'Kodak Gold 200',
    shortName: 'Gold 200',
    stockSpec: 'C-41 · Endura',
    description: 'Golden consumer emulsion with nostalgic amber midtones.',
  },
  {
    key: 'kodak_ektar_100',
    label: 'Kodak Ektar 100',
    shortName: 'Ektar 100',
    stockSpec: 'C-41 · High Density',
    description: 'Ultra-vivid fine-grain negative with crisp reds and blues.',
  },
  {
    key: 'fujicolor_pro_400h',
    label: 'Fuji Pro 400H',
    shortName: 'Pro 400H',
    stockSpec: 'C-41 · 3513',
    description: 'Airy pastel greens and cool neutral shadow separation.',
  },
  {
    key: 'fujicolor_superia_200',
    label: 'Fuji Superia 200',
    shortName: 'Superia 200',
    stockSpec: 'C-41 · 3513',
    description: 'Crisp emerald shadows and lively magenta-neutral highlights.',
  },
  {
    key: 'cinestill_800t',
    label: 'CineStill 800T',
    shortName: '800T',
    stockSpec: 'Remjet-Off · 2383',
    description: 'Tungsten-balanced street stock famous for crimson point halos.',
  },
  {
    key: 'kodak_kodachrome_64_experimental',
    label: 'Kodachrome 64',
    shortName: 'Kodachrome',
    stockSpec: 'K-14 Slide',
    description: 'Dense archival reversal palette with sculptural contrast.',
  },
  {
    key: 'fujichrome_velvia_50',
    label: 'Fuji Velvia 50',
    shortName: 'Velvia 50',
    stockSpec: 'E-6 Slide',
    description: 'High-density landscape slide with saturated twilight tones.',
  },
  {
    key: 'kodak_eastman_double_x_5222',
    label: 'Kodak Double-X 5222',
    shortName: 'Double-X',
    stockSpec: 'B&W Cinema',
    description: 'Classic monochrome motion picture negative with gritty silver.',
  },
  {
    key: 'ilford_hp5_plus_400',
    label: 'Ilford HP5 Plus 400',
    shortName: 'HP5 400',
    stockSpec: 'B&W Silver',
    description: 'Classic British silver-gelatin monochrome with rich shadow grain.',
  },
];

/**
 * Curated non-Dehancer catalog (32 distinct looks, zero duplicates or novelty clutter).
 * Combined with the isolated 12-stock Dehancer folder = 44 museum-grade looks total.
 */
export const CURATED_LOOK_CATEGORIES: readonly CuratedLookCategory[] = [
  {
    name: 'Fujifilm',
    looks: [
      { key: 'classic_chrome_composed', label: 'Classic Chrome' },
      { key: 'classic_neg', label: 'Classic Neg' },
      { key: 'nostalgic_neg_composed', label: 'Nostalgic Neg' },
      { key: 'reala_ace_composed', label: 'Reala Ace' },
      { key: 'astia', label: 'Astia' },
      { key: 'provia_composed', label: 'Provia' },
      { key: 'velvia', label: 'Velvia' },
      { key: 'pro_neg_std_composed', label: 'Pro Neg Std' },
      { key: 'eterna_cinema_composed', label: 'Eterna Cinema' },
      { key: 'eterna_bleach_bypass_composed', label: 'Eterna Bleach' },
    ],
  },
  {
    name: 'Print & Cine',
    looks: [
      { key: 'spektra_kodak_portra_160_endura', label: 'Portra 160 · Endura' },
      { key: 'spektra_kodak_portra_800_endura', label: 'Portra 800 · Endura' },
      { key: 'spektra_kodak_portra_800_push1_endura', label: 'Portra 800 +1' },
      { key: 'spektra_kodak_ultramax_400_endura', label: 'Ultramax 400' },
      { key: 'spektra_kodak_vision3_50d_2383', label: 'Vision3 50D · 2383' },
      { key: 'spektra_kodak_vision3_200t_2383', label: 'Vision3 200T · 2383' },
      { key: 'spektra_kodak_verita_200d_2383', label: 'Verita 200D · 2383' },
      { key: 'spektra_fuji_c200_ca', label: 'Fuji C200 · CA' },
      { key: 'spektra_fuji_xtra_400_ca', label: 'Superia X-Tra 400' },
      { key: 'spektra_fuji_provia_100f', label: 'Provia 100F' },
      { key: 'spektra_kodak_ektachrome_100', label: 'Ektachrome 100' },
      { key: 'fuji_natura_1600_ca_dpii', label: 'Natura 1600' },
      { key: 'aerocolor_endura_premier', label: 'Aerocolor IV' },
      { key: 'fp100c_fujiflex_new', label: 'FP-100C Instant' },
      { key: 'instax_color_fujiflex_new', label: 'Instax Color' },
      { key: 'cinestill_50d', label: 'CineStill 50D' },
    ],
  },
  {
    name: 'B&W',
    looks: [
      { key: 'fujifilm_neopan_acros_100', label: 'Neopan Acros 100' },
      { key: 'trix_400_polymax_grade_2', label: 'Tri-X 400 · Grade 2' },
      { key: 'trix_400_polymax_grade_3', label: 'Tri-X 400 · Grade 3' },
      { key: 'agfa_scala_200x', label: 'Agfa Scala 200x' },
      { key: 'ilford_xp2_super_400', label: 'Ilford XP2 400' },
      { key: 'rollei_ortho_25', label: 'Rollei Ortho 25' },
    ],
  },
];

export const DEHANCER_LOOK_KEYS: ReadonlySet<string> = new Set(DEHANCER_LOOKS.map((l) => l.key));

const DEHANCER_BY_KEY = new Map<string, DehancerLookSpec>(DEHANCER_LOOKS.map((l) => [l.key, l]));

const DISPLAY_NAME_BY_KEY = new Map<string, string>();
for (const l of DEHANCER_LOOKS) DISPLAY_NAME_BY_KEY.set(l.key, l.shortName);
for (const cat of CURATED_LOOK_CATEGORIES) {
  for (const l of cat.looks) DISPLAY_NAME_BY_KEY.set(l.key, l.label);
}

export function getDehancerLook(rawKey: string): DehancerLookSpec | undefined {
  const key = rawKey.startsWith('p:') ? rawKey.slice(2) : rawKey;
  return DEHANCER_BY_KEY.get(key);
}

export function getCuratedDisplayName(rawKey: string): string | undefined {
  const key = rawKey.startsWith('p:') ? rawKey.slice(2) : rawKey;
  return DISPLAY_NAME_BY_KEY.get(key);
}

export interface DehancerGlobalBridge {
  looks: readonly DehancerLookSpec[];
  keys: ReadonlySet<string>;
  curated: readonly CuratedLookCategory[];
  get: (rawKey: string) => DehancerLookSpec | undefined;
  displayName: (rawKey: string) => string | undefined;
}

export function installDehancerBridge(): void {
  (window as unknown as { __omsDehancer?: DehancerGlobalBridge }).__omsDehancer = {
    looks: DEHANCER_LOOKS,
    keys: DEHANCER_LOOK_KEYS,
    curated: CURATED_LOOK_CATEGORIES,
    get: getDehancerLook,
    displayName: getCuratedDisplayName,
  };
}
