/**
 * Dedicated Dehancer photochemical film stock registry.
 *
 * All 12 stocks map directly to calibrated 33^3 binary LUTs already shipped in
 * `vendor/luts/<key>.bin` and rendered on the GPU by WebGL2 (`FXR`). Isolating
 * them in `src/ts/dehancer/` keeps them cleanly separated both in code and in
 * the UI (`Looks -> Dehancer`, excluded from `All`).
 */

export interface DehancerLookSpec {
  readonly key: string;
  readonly label: string;
  readonly shortName: string;
  readonly stockSpec: string;
  readonly description: string;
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
    key: 'trix_400_polymax_grade_2',
    label: 'Kodak Tri-X 400',
    shortName: 'Tri-X 400',
    stockSpec: 'B&W Silver',
    description: 'Iconic photojournalism silver gelatin curve with deep blacks.',
  },
];

export const DEHANCER_LOOK_KEYS: ReadonlySet<string> = new Set(DEHANCER_LOOKS.map((l) => l.key));

const DEHANCER_BY_KEY = new Map<string, DehancerLookSpec>(DEHANCER_LOOKS.map((l) => [l.key, l]));

export function getDehancerLook(rawKey: string): DehancerLookSpec | undefined {
  const key = rawKey.startsWith('p:') ? rawKey.slice(2) : rawKey;
  return DEHANCER_BY_KEY.get(key);
}

export interface DehancerGlobalBridge {
  looks: readonly DehancerLookSpec[];
  keys: ReadonlySet<string>;
  get: (rawKey: string) => DehancerLookSpec | undefined;
}

export function installDehancerBridge(): void {
  (window as unknown as { __omsDehancer?: DehancerGlobalBridge }).__omsDehancer = {
    looks: DEHANCER_LOOKS,
    keys: DEHANCER_LOOK_KEYS,
    get: getDehancerLook,
  };
}
