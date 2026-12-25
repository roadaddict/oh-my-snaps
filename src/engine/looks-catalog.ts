import { DEHANCER_LOOKS } from './dehancer/dehancer-looks.ts';
import type { FilmLook } from './types.ts';

export const ORIGINAL_LOOK: FilmLook = {
  id: 'original',
  name: 'Original',
  shortName: 'Original',
  category: 'film',
  description: 'Unaltered camera image with zero film emulation applied.',
};

export const CORE_LOOKS: readonly FilmLook[] = [
  // Film (Fujifilm simulations & timeless emulsions)
  {
    id: 'classic-chrome',
    lutKey: 'classic_chrome_composed',
    name: 'Classic Chrome',
    shortName: 'Chrome',
    category: 'film',
    description: 'Documentary muted reds with deep slate shadows.',
  },
  {
    id: 'classic-neg',
    lutKey: 'classic_neg',
    name: 'Classic Neg',
    shortName: 'Classic Neg',
    category: 'film',
    description: 'High-contrast street negative with cool cyan shadows.',
  },
  {
    id: 'nostalgic-neg',
    lutKey: 'nostalgic_neg_composed',
    name: 'Nostalgic Neg',
    shortName: 'Nostalgic',
    category: 'film',
    description: 'Amber-kissed highlights and velvety shadow roll-off.',
  },
  {
    id: 'reala-ace',
    lutKey: 'reala_ace_composed',
    name: 'Reala Ace',
    shortName: 'Reala Ace',
    category: 'film',
    description: 'Neutral faithful skin with punchy natural shadow depth.',
  },
  {
    id: 'astia',
    lutKey: 'astia',
    name: 'Astia Soft',
    shortName: 'Astia',
    category: 'film',
    description: 'Luminous soft portrait palette with gentle greens.',
  },
  {
    id: 'provia',
    lutKey: 'provia_composed',
    name: 'Provia 100F',
    shortName: 'Provia',
    category: 'film',
    description: 'Balanced daylight slide film with clean neutral whites.',
  },
  {
    id: 'portra-160',
    lutKey: 'spektra_kodak_portra_160_endura',
    name: 'Portra 160 · Endura',
    shortName: 'Portra 160',
    category: 'film',
    description: 'Fine-grain portrait print with creamy pastel highlights.',
  },
  {
    id: 'portra-800',
    lutKey: 'spektra_kodak_portra_800_endura',
    name: 'Portra 800 · Endura',
    shortName: 'Portra 800',
    category: 'film',
    description: 'Warm low-light negative with rich amber depth.',
  },
  // Cine
  {
    id: 'eterna-cinema',
    lutKey: 'eterna_cinema_composed',
    name: 'Eterna Cinema',
    shortName: 'Eterna',
    category: 'cine',
    description: 'Subdued cinematic palette with wide flat shadow latitude.',
  },
  {
    id: 'eterna-bleach',
    lutKey: 'eterna_bleach_bypass_composed',
    name: 'Bleach Bypass',
    shortName: 'Bleach',
    category: 'cine',
    description: 'Gritty silver-retained contrast with desaturated hues.',
  },
  {
    id: 'vision3-50d',
    lutKey: 'spektra_kodak_vision3_50d_2383',
    name: 'Vision3 50D · 2383',
    shortName: '50D · 2383',
    category: 'cine',
    description: 'Fine daylight motion stock printed on Kodak 2383.',
  },
  {
    id: 'vision3-200t',
    lutKey: 'spektra_kodak_vision3_200t_2383',
    name: 'Vision3 200T · 2383',
    shortName: '200T · 2383',
    category: 'cine',
    description: 'Crisp tungsten motion picture stock with subtle teal depth.',
  },
  {
    id: 'cinestill-50d',
    lutKey: 'cinestill_50d',
    name: 'CineStill 50D',
    shortName: 'CS 50D',
    category: 'cine',
    description: 'Clean sunlit cinema emulsion with delicate highlight bloom.',
  },
  // Color
  {
    id: 'velvia',
    lutKey: 'velvia',
    name: 'Velvia Vivid',
    shortName: 'Velvia',
    category: 'color',
    description: 'Saturated landscape slide with sculptural skies and foliage.',
  },
  {
    id: 'ultramax-400',
    lutKey: 'spektra_kodak_ultramax_400_endura',
    name: 'Ultramax 400',
    shortName: 'Ultramax',
    category: 'color',
    description: 'Punchy warm everyday color film with crisp contrast.',
  },
  {
    id: 'fuji-c200',
    lutKey: 'spektra_fuji_c200_ca',
    name: 'Fuji C200',
    shortName: 'Fuji C200',
    category: 'color',
    description: 'Airy daylight greens with nostalgic cool-mint shadows.',
  },
  {
    id: 'superia-xtra',
    lutKey: 'spektra_fuji_xtra_400_ca',
    name: 'Superia X-Tra 400',
    shortName: 'X-Tra 400',
    category: 'color',
    description: 'Lively street stock with emerald shadows and warm skin.',
  },
  {
    id: 'fp100c',
    lutKey: 'fp100c_fujiflex_new',
    name: 'FP-100C Instant',
    shortName: 'FP-100C',
    category: 'color',
    description: 'Peel-apart instant color print with rich glossy blacks.',
  },
  {
    id: 'ektachrome-100',
    lutKey: 'spektra_kodak_ektachrome_100',
    name: 'Ektachrome 100',
    shortName: 'Ektachrome',
    category: 'color',
    description: 'Cool crisp reversal slide with electric cobalt blues.',
  },
  {
    id: 'aerocolor-iv',
    lutKey: 'aerocolor_endura_premier',
    name: 'Aerocolor IV',
    shortName: 'Aerocolor',
    category: 'color',
    description: 'Bright fine-grain aerial negative with crisp warm reds.',
  },
  // B&W
  {
    id: 'acros-100',
    lutKey: 'fujifilm_neopan_acros_100',
    name: 'Neopan Acros 100',
    shortName: 'Acros 100',
    category: 'bw',
    description: 'Micro-grain monochrome with deep velvety black density.',
  },
  {
    id: 'trix-400-g2',
    lutKey: 'trix_400_polymax_grade_2',
    name: 'Tri-X 400 · G2',
    shortName: 'Tri-X G2',
    category: 'bw',
    description: 'Classic photojournalism silver negative with open midtones.',
  },
  {
    id: 'trix-400-g3',
    lutKey: 'trix_400_polymax_grade_3',
    name: 'Tri-X 400 · G3',
    shortName: 'Tri-X G3',
    category: 'bw',
    description: 'High-contrast darkroom print grade with snappy whites.',
  },
  {
    id: 'agfa-scala',
    lutKey: 'agfa_scala_200x',
    name: 'Agfa Scala 200x',
    shortName: 'Scala 200x',
    category: 'bw',
    description: 'Crisp black-and-white slide film with sculptural tone.',
  },
  {
    id: 'ilford-xp2',
    lutKey: 'ilford_xp2_super_400',
    name: 'Ilford XP2 400',
    shortName: 'XP2 400',
    category: 'bw',
    description: 'Silky chromogenic monochrome with generous highlight latitude.',
  },
  {
    id: 'rollei-ortho',
    lutKey: 'rollei_ortho_25',
    name: 'Rollei Ortho 25',
    shortName: 'Ortho 25',
    category: 'bw',
    description: 'Dramatic orthochromatic portrait look with deep dark reds.',
  },
];

export const BUILTIN_LOOKS: readonly FilmLook[] = [
  ORIGINAL_LOOK,
  ...CORE_LOOKS,
  ...DEHANCER_LOOKS,
];

export type LookFilterTab = 'all' | 'dehancer' | 'film' | 'cine' | 'color' | 'bw' | 'custom' | 'favs';

export function filterLooks(
  filter: LookFilterTab,
  userLooks: readonly FilmLook[],
  favouriteIds: readonly string[],
): FilmLook[] {
  if (filter === 'dehancer') {
    return [ORIGINAL_LOOK, ...DEHANCER_LOOKS];
  }
  if (filter === 'custom') {
    return [...userLooks];
  }
  if (filter === 'favs') {
    const all = [...CORE_LOOKS, ...DEHANCER_LOOKS, ...userLooks];
    const favSet = new Set(favouriteIds);
    return [ORIGINAL_LOOK, ...all.filter((l) => favSet.has(l.id))];
  }
  if (filter === 'all') {
    // Strict invariant: Dehancer stocks live exclusively in the Dehancer folder (and Favs if starred).
    return [ORIGINAL_LOOK, ...CORE_LOOKS];
  }
  return [ORIGINAL_LOOK, ...CORE_LOOKS.filter((l) => l.category === filter)];
}

export function getLookById(id: string, userLooks: readonly FilmLook[] = []): FilmLook {
  if (!id || id === 'original') return ORIGINAL_LOOK;
  return (
    BUILTIN_LOOKS.find((l) => l.id === id) ??
    userLooks.find((l) => l.id === id) ??
    ORIGINAL_LOOK
  );
}
