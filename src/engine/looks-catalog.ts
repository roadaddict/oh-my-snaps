import { DEHANCER_LOOKS } from './dehancer/dehancer-looks.ts';
import type { FilmLook } from './types.ts';

export const ORIGINAL_LOOK: FilmLook = {
  id: 'original',
  name: 'Original',
  shortName: 'Original',
  category: 'film',
  description: 'Unaltered camera image with zero film emulation applied.',
};

/**
 * Complete catalog of all 135 calibrated 33³ binary LUT presets from the original app,
 * ordered with flagship everyday stocks first (Classic Chrome, Portra 400, Gold 200, Classic Neg, etc.).
 * Every lutKey resolves to vendor/luts/<lutKey>.bin.
 */
export const CORE_LOOKS: readonly FilmLook[] = [
  { id: "classic-chrome", lutKey: "classic_chrome_composed", name: "Classic Chrome", shortName: "Chrome", category: "film", description: "Documentary muted reds with deep slate shadows.", defaultGrain: 10 },
  { id: "portra-400", lutKey: "portra_400_endura_premier", name: "Kodak Portra 400", shortName: "Portra 400", category: "film", description: "Warm luminous portrait negative printed on Endura Premier.", defaultGrain: 15 },
  { id: "gold-200", lutKey: "gold_200_endura_premier", name: "Kodak Gold 200", shortName: "Gold 200", category: "film", description: "Sun-drenched golden amber negative printed on Endura Premier.", defaultGrain: 20 },
  { id: "classic-neg", lutKey: "classic_neg", name: "Classic Neg", shortName: "Classic Neg", category: "film", description: "High-contrast street negative with cool cyan shadows.", defaultGrain: 15 },
  { id: "portra-160", lutKey: "portra_160_endura_premier", name: "Kodak Portra 160", shortName: "Portra 160", category: "film", description: "Fine-grain portrait print with creamy pastel highlights.", defaultGrain: 10 },
  { id: "portra-800", lutKey: "portra_800_endura_premier", name: "Kodak Portra 800", shortName: "Portra 800", category: "film", description: "Warm low-light negative with rich amber depth.", defaultGrain: 25 },
  { id: "ektar-100", lutKey: "ektar_100_endura_premier", name: "Kodak Ektar 100", shortName: "Ektar 100", category: "film", description: "Vivid fine-grain color negative with rich reds and blues.", defaultGrain: 10 },
  { id: "fuji-pro-400h", lutKey: "fuji_pro_400h_ca_maxima", name: "Fuji Pro 400H", shortName: "Pro 400H", category: "film", description: "Airy pastel greens and cool neutral shadow separation.", defaultGrain: 15 },
  { id: "superia-xtra", lutKey: "fuji_superia_xtra_400_ca_dpii", name: "Superia X-Tra 400", shortName: "X-Tra 400", category: "film", description: "Lively street stock with emerald shadows and warm skin.", defaultGrain: 25 },
  { id: "nostalgic-neg", lutKey: "nostalgic_neg_composed", name: "Nostalgic Neg", shortName: "Nostalgic", category: "film", description: "Amber-kissed highlights and velvety shadow roll-off.", defaultGrain: 15 },
  { id: "reala-ace", lutKey: "reala_ace_composed", name: "Reala Ace", shortName: "Reala Ace", category: "film", description: "Neutral faithful skin with punchy natural shadow depth." },
  { id: "astia", lutKey: "astia", name: "Astia Soft", shortName: "Astia", category: "film", description: "Luminous soft portrait palette with gentle greens." },
  { id: "provia", lutKey: "provia_composed", name: "Provia 100F", shortName: "Provia", category: "film", description: "Balanced daylight slide film with clean neutral whites.", defaultGrain: 10 },
  { id: "kodak-color-plus-200", lutKey: "kodak_color_plus_200", name: "Kodak ColorPlus 200", shortName: "ColorPlus", category: "film", description: "Nostalgic warm yellow-amber consumer color negative.", defaultGrain: 20, defaultHalation: 37, defaultBloom: 19 },
  { id: "kodak-ultramax-400", lutKey: "kodak_ultramax_400", name: "Kodak Ultramax 400", shortName: "Ultramax", category: "film", description: "Punchy warm everyday color film with crisp contrast.", defaultGrain: 46, defaultHalation: 64, defaultBloom: 27 },
  { id: "kodak-gold-200", lutKey: "kodak_gold_200", name: "Kodak Gold 200 (Raw)", shortName: "Gold Raw", category: "film", description: "Classic Kodak Gold 200 negative emulsion.", defaultGrain: 20, defaultHalation: 37, defaultBloom: 19 },
  { id: "eterna-cinema", lutKey: "eterna_cinema_composed", name: "Eterna Cinema", shortName: "Eterna", category: "cine", description: "Subdued cinematic palette with wide flat shadow latitude.", defaultPrint: "kodak-2383" },
  { id: "eterna-bleach", lutKey: "eterna_bleach_bypass_composed", name: "Bleach Bypass", shortName: "Bleach", category: "cine", description: "Gritty silver-retained contrast with desaturated hues.", defaultPrint: "kodak-2383" },
  { id: "cinestill-800t", lutKey: "cinestill_800t", name: "CineStill 800T", shortName: "CS 800T", category: "cine", description: "Tungsten night cinema stock with crimson highlight halos.", defaultPrint: "kodak-2383", noRemjet: true, defaultGrain: 30, defaultHalation: 65, defaultBloom: 50 },
  { id: "cinestill-50d", lutKey: "cinestill_50d", name: "CineStill 50D", shortName: "CS 50D", category: "cine", description: "Clean sunlit cinema emulsion with delicate highlight bloom.", defaultPrint: "kodak-2383", noRemjet: true, defaultGrain: 27, defaultHalation: 61, defaultBloom: 31 },
  { id: "vision3-500t-2383", lutKey: "vision3_500t_2383", name: "Vision3 500T · 2383", shortName: "500T·2383", category: "cine", description: "Tungsten motion stock printed on Kodak 2383.", defaultPrint: "kodak-2383" },
  { id: "vision3-250d-2383", lutKey: "vision3_250d_2383", name: "Vision3 250D · 2383", shortName: "250D·2383", category: "cine", description: "Daylight motion stock printed on Kodak 2383.", defaultPrint: "kodak-2383" },
  { id: "vision3-50d-2383", lutKey: "vision3_50d_2383", name: "Vision3 50D · 2383", shortName: "50D·2383", category: "cine", description: "Fine daylight motion stock printed on Kodak 2383.", defaultPrint: "kodak-2383" },
  { id: "vision3-200t-2383", lutKey: "vision3_200t_2383", name: "Vision3 200T · 2383", shortName: "200T·2383", category: "cine", description: "Crisp tungsten motion stock with subtle teal depth.", defaultPrint: "kodak-2383" },
  { id: "velvia", lutKey: "velvia", name: "Velvia Vivid", shortName: "Velvia", category: "color", description: "Saturated landscape slide with sculptural skies and foliage." },
  { id: "fp100c-fujiflex-new", lutKey: "fp100c_fujiflex_new", name: "FP-100C Instant", shortName: "FP-100C", category: "color", description: "Peel-apart instant color print with rich glossy blacks." },
  { id: "instax-color-fujiflex-new", lutKey: "instax_color_fujiflex_new", name: "Instax Color", shortName: "Instax", category: "color", description: "Instant integral color film with soft pastel whites." },
  { id: "a-beach-preset", lutKey: "a_beach_preset", name: "Coastal Beach", shortName: "Beach", category: "color", description: "Airy sunlit coastal look with soft bleached highlights." },
  { id: "acros-100", lutKey: "fujifilm_neopan_acros_100", name: "Neopan Acros 100", shortName: "Acros 100", category: "bw", description: "Micro-grain monochrome with deep velvety blacks.", defaultGrain: 21, defaultHalation: 27, defaultBloom: 10 },
  { id: "trix-400-g2", lutKey: "trix_400_polymax_grade_2", name: "Tri-X 400 · G2", shortName: "Tri-X G2", category: "bw", description: "Classic photojournalism silver negative with open midtones." },
  { id: "trix-400-g3", lutKey: "trix_400_polymax_grade_3", name: "Tri-X 400 · G3", shortName: "Tri-X G3", category: "bw", description: "High-contrast darkroom print grade with snappy whites." },
  { id: "ilford-hp5-plus-400", lutKey: "ilford_hp5_plus_400", name: "Ilford HP5 Plus 400", shortName: "HP5 400", category: "bw", description: "Versatile British monochrome with open shadow latitude.", defaultGrain: 33, defaultHalation: 29, defaultBloom: 13 },
  { id: "kodak-eastman-double-x-5222", lutKey: "kodak_eastman_double_x_5222", name: "Double-X 5222", shortName: "Double-X", category: "bw", description: "Classic monochrome cinema stock with gritty silver tone.", defaultGrain: 59, defaultHalation: 54 },
  { id: "agfa-scala", lutKey: "agfa_scala_200x", name: "Agfa Scala 200x", shortName: "Scala 200x", category: "bw", description: "Crisp black-and-white slide film with sculptural tone.", defaultGrain: 17, defaultHalation: 18, defaultBloom: 39 },
  { id: "ilford-xp2", lutKey: "ilford_xp2_super_400", name: "Ilford XP2 400", shortName: "XP2 400", category: "bw", description: "Silky chromogenic monochrome with wide highlight latitude.", defaultGrain: 89, defaultHalation: 52 },
  { id: "rollei-ortho", lutKey: "rollei_ortho_25", name: "Rollei Ortho 25", shortName: "Ortho 25", category: "bw", description: "Dramatic orthochromatic look with deep dark reds.", defaultGrain: 19, defaultHalation: 42, defaultBloom: 19 },
  { id: "pro-neg-std", lutKey: "pro_neg_std_composed", name: "PRO Neg. Std", shortName: "Pro Neg", category: "film", description: "Gentle studio portrait tone with smooth skin gradations." },
  { id: "portra-400-supra-endura", lutKey: "portra_400_supra_endura", name: "Portra 400 Supra Endura", shortName: "Portra 400 S", category: "film", description: "Portra 400 Supra Endura calibrated 33³ film emulation LUT." },
  { id: "portra-400-portra-endura", lutKey: "portra_400_portra_endura", name: "Portra 400 Portra Endura", shortName: "Portra 400 P", category: "film", description: "Portra 400 Portra Endura calibrated 33³ film emulation LUT." },
  { id: "ultramax-500-endura-premier", lutKey: "ultramax_500_endura_premier", name: "Ultramax 500 Endura Premier", shortName: "Ultramax 500", category: "film", description: "Ultramax 500 Endura Premier calibrated 33³ film emulation LUT." },
  { id: "vericolor-iii-endura-premier", lutKey: "vericolor_iii_endura_premier", name: "Vericolor III Endura Premier", shortName: "Vericolor III", category: "film", description: "Vericolor III Endura Premier calibrated 33³ film emulation LUT." },
  { id: "fuji-pro-160c-ca-maxima", lutKey: "fuji_pro_160c_ca_maxima", name: "Fuji Pro 160C CA Maxima", shortName: "Fuji Pro 160", category: "film", description: "Fuji Pro 160C CA Maxima calibrated 33³ film emulation LUT." },
  { id: "fuji-pro-160s-ca-dpii", lutKey: "fuji_pro_160s_ca_dpii", name: "Fuji Pro 160S CA DPII", shortName: "Fuji Pro 160", category: "film", description: "Fuji Pro 160S CA DPII calibrated 33³ film emulation LUT." },
  { id: "fuji-c200-ca-dpii", lutKey: "fuji_c200_ca_dpii", name: "Fuji C200 CA DPII", shortName: "Fuji C200 CA", category: "film", description: "Fuji C200 CA DPII calibrated 33³ film emulation LUT." },
  { id: "fuji-superia-reala-ca-pro-pdii", lutKey: "fuji_superia_reala_ca_pro_pdii", name: "Fuji Superia Reala CA Pro PDII", shortName: "Fuji Superia", category: "film", description: "Fuji Superia Reala CA Pro PDII calibrated 33³ film emulation LUT." },
  { id: "fuji-natura-1600-ca-dpii", lutKey: "fuji_natura_1600_ca_dpii", name: "Fuji Natura 1600 CA DPII", shortName: "Fuji Natura", category: "film", description: "Fuji Natura 1600 CA DPII calibrated 33³ film emulation LUT." },
  { id: "vision3-250d-2393", lutKey: "vision3_250d_2393", name: "Vision3 250D 2393", shortName: "Vision3 250D", category: "cine", description: "Motion-picture Vision3 250D 2393 cinema print curve.", defaultPrint: "kodak-2383" },
  { id: "vision3-500t-2393", lutKey: "vision3_500t_2393", name: "Vision3 500T 2393", shortName: "Vision3 500T", category: "cine", description: "Motion-picture Vision3 500T 2393 cinema print curve.", defaultPrint: "kodak-2383" },
  { id: "velvia-50-ilfochrome-m", lutKey: "velvia_50_ilfochrome_m", name: "Velvia 50 Ilfochrome M", shortName: "Velvia 50", category: "color", description: "Color reversal slide film profile for Velvia 50 Ilfochrome M." },
  { id: "provia-100f-ilfochrome-m", lutKey: "provia_100f_ilfochrome_m", name: "Provia 100F Ilfochrome M", shortName: "Provia 100F", category: "color", description: "Color reversal slide film profile for Provia 100F Ilfochrome M." },
  { id: "ektachrome-100d-radiance-iii", lutKey: "ektachrome_100d_radiance_iii", name: "Ektachrome 100D Radiance III", shortName: "Ektachrome 1", category: "color", description: "Color reversal slide film profile for Ektachrome 100D Radiance III." },
  { id: "kodachrome-64-radiance-iii", lutKey: "kodachrome_64_radiance_iii", name: "Kodachrome 64 Radiance III", shortName: "Kodachrome 64", category: "color", description: "Color reversal slide film profile for Kodachrome 64 Radiance III." },
  { id: "aerocolor-endura-premier", lutKey: "aerocolor_endura_premier", name: "Aerocolor Endura Premier", shortName: "Aerocolor", category: "color", description: "Aerocolor Endura Premier calibrated 33³ film emulation LUT." },
  { id: "aerocolor-high-endura-premier", lutKey: "aerocolor_high_endura_premier", name: "Aerocolor High Endura Premier", shortName: "Aerocolor Hi", category: "color", description: "Aerocolor High Endura Premier calibrated 33³ film emulation LUT." },
  { id: "agfa-vista-100-ca-dpii", lutKey: "agfa_vista_100_ca_dpii", name: "Agfa Vista 100 CA DPII", shortName: "Vista 100 CA", category: "color", description: "Agfa Vista 100 CA DPII calibrated 33³ film emulation LUT." },
  { id: "kodak-5222-polymax-grade-2", lutKey: "kodak_5222_polymax_grade_2", name: "Kodak 5222 Polymax Grade 2", shortName: "5222 G2", category: "bw", description: "Monochrome Kodak 5222 Polymax Grade 2 silver-gelatin film curve." },
  { id: "kodak-5222-2302-dev-5", lutKey: "kodak_5222_2302_dev_5", name: "Kodak 5222 2302 Dev 5", shortName: "5222 2302 De", category: "bw", description: "Monochrome Kodak 5222 2302 Dev 5 silver-gelatin film curve." },
  { id: "adox-color-implosion-100", lutKey: "adox_color_implosion_100", name: "Adox Color Implosion 100", shortName: "Adox Color I", category: "color", description: "Adox Color Implosion 100 calibrated 33³ film emulation LUT.", defaultGrain: 100, defaultHalation: 52, defaultBloom: 20 },
  { id: "agfa-agfacolor-100", lutKey: "agfa_agfacolor_100", name: "Agfa Agfacolor 100", shortName: "Agfacolor 100", category: "film", description: "Agfa Agfacolor 100 calibrated 33³ film emulation LUT.", defaultGrain: 33, defaultHalation: 56 },
  { id: "agfa-agfacolor-portrait-xps-160", lutKey: "agfa_agfacolor_portrait_xps_160", name: "Agfa Agfacolor Portrait Xps 160", shortName: "Agfacolor Po", category: "film", description: "Agfa Agfacolor Portrait Xps 160 calibrated 33³ film emulation LUT.", defaultGrain: 23, defaultHalation: 56, defaultBloom: 24 },
  { id: "agfa-agfacolor-xrs-200-exp-1991", lutKey: "agfa_agfacolor_xrs_200_exp_1991", name: "Agfa Agfacolor XRS 200 Exp 1991", shortName: "Agfacolor XR", category: "film", description: "Agfa Agfacolor XRS 200 Exp 1991 calibrated 33³ film emulation LUT.", defaultGrain: 34, defaultHalation: 66, defaultBloom: 27 },
  { id: "agfa-chrome-rsx-ii-200-exp-2006", lutKey: "agfa_chrome_rsx_ii_200_exp_2006", name: "Agfa Chrome RSX II 200 Exp 2006", shortName: "Chrome RSX I", category: "film", description: "Agfa Chrome RSX II 200 Exp 2006 calibrated 33³ film emulation LUT.", defaultGrain: 17, defaultHalation: 33, defaultBloom: 45 },
  { id: "ambrotype-by-anatolee-green", lutKey: "ambrotype_by_anatolee_green", name: "Ambrotype By Anatolee Green", shortName: "Ambrotype By", category: "color", description: "Ambrotype By Anatolee Green calibrated 33³ film emulation LUT.", defaultGrain: 7, defaultBloom: 51 },
  { id: "astrum-color-negative-125", lutKey: "astrum_color_negative_125", name: "Astrum Color Negative 125", shortName: "Astrum Color", category: "film", description: "Astrum Color Negative 125 calibrated 33³ film emulation LUT.", defaultGrain: 25, defaultHalation: 59, defaultBloom: 10 },
  { id: "fuji-eterna-vivid-500-exp-2013", lutKey: "fuji_eterna_vivid_500_exp_2013", name: "Fuji Eterna Vivid 500 Exp 2013", shortName: "Fuji Eterna", category: "cine", description: "Fuji Eterna Vivid 500 Exp 2013 calibrated 33³ film emulation LUT.", defaultPrint: "kodak-2383", defaultGrain: 49, defaultHalation: 64, defaultBloom: 21 },
  { id: "fuji-reala-500d-exp-2013", lutKey: "fuji_reala_500d_exp_2013", name: "Fuji Reala 500D Exp 2013", shortName: "Fuji Reala 5", category: "cine", description: "Fuji Reala 500D Exp 2013 calibrated 33³ film emulation LUT.", defaultPrint: "kodak-2383", defaultGrain: 56, defaultHalation: 61, defaultBloom: 21 },
  { id: "fujichrome-cdu-ii-cross", lutKey: "fujichrome_cdu_ii_cross", name: "Fujichrome CDU II Cross", shortName: "CDU II Cross", category: "color", description: "Fujichrome CDU II Cross calibrated 33³ film emulation LUT.", defaultGrain: 51, defaultHalation: 67, defaultBloom: 32 },
  { id: "fujichrome-provia-100f", lutKey: "fujichrome_provia_100f", name: "Fujichrome Provia 100F", shortName: "Provia 100F", category: "color", description: "Fujichrome Provia 100F calibrated 33³ film emulation LUT.", defaultGrain: 18, defaultHalation: 44, defaultBloom: 17 },
  { id: "fujichrome-velvia-100", lutKey: "fujichrome_velvia_100", name: "Fujichrome Velvia 100", shortName: "Velvia 100", category: "color", description: "Fujichrome Velvia 100 calibrated 33³ film emulation LUT.", defaultGrain: 20, defaultHalation: 37, defaultBloom: 19 },
  { id: "fujichrome-velvia-50", lutKey: "fujichrome_velvia_50", name: "Fujichrome Velvia 50", shortName: "Velvia 50", category: "color", description: "Fujichrome Velvia 50 calibrated 33³ film emulation LUT.", defaultGrain: 20, defaultHalation: 37, defaultBloom: 19 },
  { id: "fujicolor-100", lutKey: "fujicolor_100", name: "Fujicolor 100", shortName: "100", category: "film", description: "Fujicolor 100 calibrated 33³ film emulation LUT.", defaultGrain: 24, defaultHalation: 52, defaultBloom: 20 },
  { id: "fujicolor-c200", lutKey: "fujicolor_c200", name: "Fujicolor C200", shortName: "C200", category: "film", description: "Fujicolor C200 calibrated 33³ film emulation LUT.", defaultGrain: 27, defaultHalation: 59, defaultBloom: 24 },
  { id: "fujicolor-natura-1600", lutKey: "fujicolor_natura_1600", name: "Fujicolor Natura 1600", shortName: "Natura 1600", category: "film", description: "Fujicolor Natura 1600 calibrated 33³ film emulation LUT.", defaultGrain: 55, defaultHalation: 57, defaultBloom: 22 },
  { id: "fujicolor-print-industrial-100", lutKey: "fujicolor_print_industrial_100", name: "Fujicolor Print Industrial 100", shortName: "Print Indust", category: "film", description: "Fujicolor Print Industrial 100 calibrated 33³ film emulation LUT.", defaultGrain: 35, defaultHalation: 53, defaultBloom: 25 },
  { id: "fujicolor-print-industrial-400", lutKey: "fujicolor_print_industrial_400", name: "Fujicolor Print Industrial 400", shortName: "Print Indust", category: "film", description: "Fujicolor Print Industrial 400 calibrated 33³ film emulation LUT.", defaultGrain: 51, defaultHalation: 57, defaultBloom: 27 },
  { id: "fujicolor-pro-400h", lutKey: "fujicolor_pro_400h", name: "Fujicolor Pro 400H", shortName: "Pro 400H", category: "film", description: "Fujicolor Pro 400H calibrated 33³ film emulation LUT.", defaultGrain: 17, defaultHalation: 40, defaultBloom: 28 },
  { id: "fujicolor-superia-1600", lutKey: "fujicolor_superia_1600", name: "Fujicolor Superia 1600", shortName: "Superia 1600", category: "film", description: "Fujicolor Superia 1600 calibrated 33³ film emulation LUT.", defaultGrain: 43, defaultHalation: 59, defaultBloom: 28 },
  { id: "fujicolor-superia-200", lutKey: "fujicolor_superia_200", name: "Fujicolor Superia 200", shortName: "Superia 200", category: "film", description: "Fujicolor Superia 200 calibrated 33³ film emulation LUT.", defaultGrain: 33, defaultHalation: 60, defaultBloom: 31 },
  { id: "fujifilm-fp-100c", lutKey: "fujifilm_fp_100c", name: "Fujifilm Fp 100C", shortName: "Fp 100C", category: "film", description: "Fujifilm Fp 100C calibrated 33³ film emulation LUT.", defaultGrain: 13, defaultHalation: 45, defaultBloom: 35 },
  { id: "fujifilm-fp-100c-digital-intermediate", lutKey: "fujifilm_fp_100c_digital_intermediate", name: "Fujifilm Fp 100C Digital Intermediate", shortName: "Fp 100C DI", category: "film", description: "Fujifilm Fp 100C Digital Intermediate calibrated 33³ film emulation LUT.", defaultGrain: 13, defaultHalation: 45, defaultBloom: 35 },
  { id: "fujifilm-instax", lutKey: "fujifilm_instax", name: "Fujifilm Instax", shortName: "Instax", category: "film", description: "Fujifilm Instax calibrated 33³ film emulation LUT.", defaultGrain: 15, defaultHalation: 34, defaultBloom: 58 },
  { id: "fujifilm-instax-digital-intermediate", lutKey: "fujifilm_instax_digital_intermediate", name: "Fujifilm Instax Digital Intermediate", shortName: "Instax DI", category: "film", description: "Fujifilm Instax Digital Intermediate calibrated 33³ film emulation LUT.", defaultGrain: 15, defaultHalation: 53, defaultBloom: 12 },
  { id: "ilford-hp5-plus-400-push-2", lutKey: "ilford_hp5_plus_400_push_2", name: "Ilford HP5 Plus 400 Push 2", shortName: "Ilford HP5 P", category: "bw", description: "Ilford HP5 Plus 400 Push 2 calibrated 33³ film emulation LUT.", defaultGrain: 42, defaultHalation: 26, defaultBloom: 10 },
  { id: "kodak-aerocolor-iv-125", lutKey: "kodak_aerocolor_iv_125", name: "Kodak Aerocolor IV 125", shortName: "Aerocolor IV", category: "film", description: "Kodak Aerocolor IV 125 calibrated 33³ film emulation LUT.", defaultGrain: 38, defaultHalation: 59, defaultBloom: 15 },
  { id: "kodak-ektachrome-e100-2017", lutKey: "kodak_ektachrome_e100_2017", name: "Kodak Ektachrome E100 2017", shortName: "Ektachrome E", category: "color", description: "Kodak Ektachrome E100 2017 calibrated 33³ film emulation LUT.", defaultGrain: 18, defaultHalation: 41, defaultBloom: 31 },
  { id: "kodak-ektar-100", lutKey: "kodak_ektar_100", name: "Kodak Ektar 100", shortName: "Ektar 100", category: "film", description: "Kodak Ektar 100 calibrated 33³ film emulation LUT.", defaultGrain: 13, defaultHalation: 41, defaultBloom: 20 },
  { id: "kodak-ektar-25-exp-1996", lutKey: "kodak_ektar_25_exp_1996", name: "Kodak Ektar 25 Exp 1996", shortName: "Ektar 25 '$1", category: "film", description: "Kodak Ektar 25 Exp 1996 calibrated 33³ film emulation LUT.", defaultGrain: 28, defaultHalation: 64 },
  { id: "kodak-kodachrome-64-experimental", lutKey: "kodak_kodachrome_64_experimental", name: "Kodak Kodachrome 64 Experimental", shortName: "Kodachrome 64", category: "color", description: "Kodak Kodachrome 64 Experimental calibrated 33³ film emulation LUT.", defaultGrain: 20, defaultHalation: 63 },
  { id: "kodak-plus-x-pan-125-exp-1979", lutKey: "kodak_plus_x_pan_125_exp_1979", name: "Kodak Plus X Pan 125 Exp 1979", shortName: "Plus X Pan 1", category: "bw", description: "Monochrome Kodak Plus X Pan 125 Exp 1979 silver-gelatin film curve.", defaultGrain: 18, defaultHalation: 30, defaultBloom: 16 },
  { id: "willam", lutKey: "willam", name: "Willam", shortName: "Willam", category: "bw", description: "Monochrome Willam silver-gelatin film curve." },
  { id: "willam-2-0", lutKey: "willam_2.0", name: "Willam 2.0", shortName: "Willam 2.0", category: "bw", description: "Monochrome Willam 2.0 silver-gelatin film curve." },
  { id: "kodak-portra-160", lutKey: "kodak_portra_160", name: "Kodak Portra 160", shortName: "Portra 160", category: "film", description: "Kodak Portra 160 calibrated 33³ film emulation LUT.", defaultGrain: 8, defaultHalation: 37, defaultBloom: 26 },
  { id: "kodak-portra-160nc", lutKey: "kodak_portra_160nc", name: "Kodak Portra 160nc", shortName: "Portra 160nc", category: "film", description: "Kodak Portra 160nc calibrated 33³ film emulation LUT.", defaultGrain: 8, defaultHalation: 37, defaultBloom: 26 },
  { id: "kodak-portra-160vc", lutKey: "kodak_portra_160vc", name: "Kodak Portra 160vc", shortName: "Portra 160vc", category: "film", description: "Kodak Portra 160vc calibrated 33³ film emulation LUT.", defaultGrain: 8, defaultHalation: 37, defaultBloom: 26 },
  { id: "kodak-portra-400", lutKey: "kodak_portra_400", name: "Kodak Portra 400", shortName: "Portra 400", category: "film", description: "Kodak Portra 400 calibrated 33³ film emulation LUT.", defaultGrain: 8, defaultHalation: 59, defaultBloom: 26 },
  { id: "kodak-portra-800", lutKey: "kodak_portra_800", name: "Kodak Portra 800", shortName: "Portra 800", category: "film", description: "Kodak Portra 800 calibrated 33³ film emulation LUT.", defaultGrain: 9, defaultHalation: 42, defaultBloom: 28 },
  { id: "kodak-pro-image-100", lutKey: "kodak_pro_image_100", name: "Kodak Pro Image 100", shortName: "Pro Image 100", category: "film", description: "Kodak Pro Image 100 calibrated 33³ film emulation LUT.", defaultGrain: 18, defaultHalation: 40, defaultBloom: 19 },
  { id: "kodak-supra-100", lutKey: "kodak_supra_100", name: "Kodak Supra 100", shortName: "Supra 100", category: "film", description: "Kodak Supra 100 calibrated 33³ film emulation LUT.", defaultGrain: 31, defaultHalation: 77 },
  { id: "kodak-vision3-200t", lutKey: "kodak_vision3_200t", name: "Kodak Vision3 200T", shortName: "Vision3 200T", category: "cine", description: "Kodak Vision3 200T calibrated 33³ film emulation LUT.", defaultPrint: "kodak-2383", defaultGrain: 24, defaultHalation: 39, defaultBloom: 24 },
  { id: "kodak-vision3-250d", lutKey: "kodak_vision3_250d", name: "Kodak Vision3 250D", shortName: "Vision3 250D", category: "cine", description: "Kodak Vision3 250D calibrated 33³ film emulation LUT.", defaultPrint: "kodak-2383", defaultGrain: 33, defaultHalation: 43, defaultBloom: 32 },
  { id: "kodak-vision3-500t", lutKey: "kodak_vision3_500t", name: "Kodak Vision3 500T", shortName: "Vision3 500T", category: "cine", description: "Kodak Vision3 500T calibrated 33³ film emulation LUT.", defaultPrint: "kodak-2383", defaultGrain: 41, defaultHalation: 47, defaultBloom: 19 },
  { id: "kodak-vision3-50d", lutKey: "kodak_vision3_50d", name: "Kodak Vision3 50D", shortName: "Vision3 50D", category: "cine", description: "Kodak Vision3 50D calibrated 33³ film emulation LUT.", defaultPrint: "kodak-2383", defaultGrain: 19, defaultHalation: 29, defaultBloom: 24 },
  { id: "konica-centuria-100-dnp", lutKey: "konica_centuria_100_dnp", name: "Konica Centuria 100 DNP", shortName: "Konica Centu", category: "film", description: "Konica Centuria 100 DNP calibrated 33³ film emulation LUT.", defaultGrain: 19, defaultHalation: 46, defaultBloom: 21 },
  { id: "konica-impresa-50-exp-2006", lutKey: "konica_impresa_50_exp_2006", name: "Konica Impresa 50 Exp 2006", shortName: "Konica Impre", category: "film", description: "Konica Impresa 50 Exp 2006 calibrated 33³ film emulation LUT.", defaultGrain: 15, defaultHalation: 59, defaultBloom: 16 },
  { id: "konica-minolta-vx400-super", lutKey: "konica_minolta_vx400_super", name: "Konica Minolta VX400 Super", shortName: "Konica Minol", category: "film", description: "Konica Minolta VX400 Super calibrated 33³ film emulation LUT.", defaultGrain: 15, defaultHalation: 59, defaultBloom: 16 },
  { id: "lomochrome-metropolis-xr-100-400", lutKey: "lomochrome_metropolis_xr_100_400", name: "Lomochrome Metropolis XR 100 400", shortName: "Lomochrome M", category: "color", description: "Lomochrome Metropolis XR 100 400 calibrated 33³ film emulation LUT.", defaultGrain: 71, defaultHalation: 45, defaultBloom: 11 },
  { id: "lomochrome-purple-xr-100-400-iso100", lutKey: "lomochrome_purple_xr_100_400_iso100", name: "Lomochrome Purple XR 100 400 100", shortName: "Lomochrome P", category: "color", description: "Lomochrome Purple XR 100 400 100 calibrated 33³ film emulation LUT.", defaultGrain: 46, defaultHalation: 53 },
  { id: "lomochrome-purple-xr-100-400-iso200", lutKey: "lomochrome_purple_xr_100_400_iso200", name: "Lomochrome Purple XR 100 400 200", shortName: "Lomochrome P", category: "color", description: "Lomochrome Purple XR 100 400 200 calibrated 33³ film emulation LUT.", defaultGrain: 46, defaultHalation: 53 },
  { id: "lomochrome-purple-xr-100-400-iso400", lutKey: "lomochrome_purple_xr_100_400_iso400", name: "Lomochrome Purple XR 100 400 400", shortName: "Lomochrome P", category: "color", description: "Lomochrome Purple XR 100 400 400 calibrated 33³ film emulation LUT.", defaultGrain: 46, defaultHalation: 53 },
  { id: "orwo-chrom-ut21-daylight-exp-1992", lutKey: "orwo_chrom_ut21_daylight_exp_1992", name: "Orwo Chrom Ut21 Daylight Exp 1992", shortName: "Orwo Chrom U", category: "color", description: "Orwo Chrom Ut21 Daylight Exp 1992 calibrated 33³ film emulation LUT.", defaultGrain: 31, defaultHalation: 57, defaultBloom: 30 },
  { id: "polaroid-polachrome-35-mm-exp-1986", lutKey: "polaroid_polachrome_35_mm_exp_1986", name: "Polaroid Polachrome 35 mm Exp 1986", shortName: "Polaroid Pol", category: "color", description: "Polaroid Polachrome 35 mm Exp 1986 calibrated 33³ film emulation LUT.", defaultGrain: 13, defaultHalation: 35, defaultBloom: 21 },
  { id: "polaroid-type-100-sepia-exp-2009", lutKey: "polaroid_type_100_sepia_exp_2009", name: "Polaroid Type 100 Sepia Exp 2009", shortName: "Polaroid Typ", category: "color", description: "Polaroid Type 100 Sepia Exp 2009 calibrated 33³ film emulation LUT.", defaultGrain: 7, defaultHalation: 33, defaultBloom: 39 },
  { id: "prokudin-gorskiy-1906-experimental", lutKey: "prokudin_gorskiy_1906_experimental", name: "Prokudin Gorskiy 1906 Experimental", shortName: "Prokudin Gor", category: "color", description: "Prokudin Gorskiy 1906 Experimental calibrated 33³ film emulation LUT.", defaultGrain: 20, defaultHalation: 37, defaultBloom: 19 },
  { id: "rollei-cn200", lutKey: "rollei_cn200", name: "Rollei CN200", shortName: "Rollei CN200", category: "film", description: "Rollei CN200 calibrated 33³ film emulation LUT.", defaultGrain: 38, defaultHalation: 59, defaultBloom: 22 },
  { id: "svema-type-42-exp-1991", lutKey: "svema_type_42_exp_1991", name: "Svema Type 42 Exp 1991", shortName: "Svema Type 4", category: "bw", description: "Monochrome Svema Type 42 Exp 1991 silver-gelatin film curve.", defaultGrain: 50, defaultHalation: 40, defaultBloom: 14 },
  { id: "spektra-fuji-c200-ca", lutKey: "spektra_fuji_c200_ca", name: "Spektra Fuji C200 CA", shortName: "C200 CA", category: "film", description: "Spectral-modeled Fuji C200 CA emulsion." },
  { id: "spektra-fuji-pro-400h-ca", lutKey: "spektra_fuji_pro_400h_ca", name: "Spektra Fuji Pro 400H CA", shortName: "Pro 400H CA", category: "film", description: "Spectral-modeled Fuji Pro 400H CA emulsion." },
  { id: "spektra-fuji-xtra-400-ca", lutKey: "spektra_fuji_xtra_400_ca", name: "Spektra Fuji X-Tra 400 CA", shortName: "X-Tra 400 CA", category: "film", description: "Spectral-modeled Fuji X-Tra 400 CA emulsion." },
  { id: "spektra-kodak-ektar-100-endura", lutKey: "spektra_kodak_ektar_100_endura", name: "Spektra Kodak Ektar 100 Endura", shortName: "Ektar 100 En", category: "film", description: "Spectral-modeled Kodak Ektar 100 Endura emulsion." },
  { id: "spektra-kodak-gold-200-endura", lutKey: "spektra_kodak_gold_200_endura", name: "Gold 200 · Spektra", shortName: "Gold Spk", category: "film", description: "Spectral-modeled Kodak Gold 200 on Endura paper." },
  { id: "spektra-kodak-portra-160-endura", lutKey: "spektra_kodak_portra_160_endura", name: "Spektra Kodak Portra 160 Endura", shortName: "Portra 160 E", category: "film", description: "Spectral-modeled Kodak Portra 160 Endura emulsion." },
  { id: "spektra-kodak-portra-400-endura", lutKey: "spektra_kodak_portra_400_endura", name: "Spektra Kodak Portra 400 Endura", shortName: "Portra 400 E", category: "film", description: "Spectral-modeled Kodak Portra 400 Endura emulsion." },
  { id: "spektra-kodak-portra-800-endura", lutKey: "spektra_kodak_portra_800_endura", name: "Spektra Kodak Portra 800 Endura", shortName: "Portra 800 E", category: "film", description: "Spectral-modeled Kodak Portra 800 Endura emulsion." },
  { id: "spektra-kodak-portra-800-push1-endura", lutKey: "spektra_kodak_portra_800_push1_endura", name: "Spektra Kodak Portra 800 Push1 Endura", shortName: "Portra 800 P", category: "film", description: "Spectral-modeled Kodak Portra 800 Push1 Endura emulsion." },
  { id: "spektra-kodak-portra-800-push2-endura", lutKey: "spektra_kodak_portra_800_push2_endura", name: "Spektra Kodak Portra 800 Push2 Endura", shortName: "Portra 800 P", category: "film", description: "Spectral-modeled Kodak Portra 800 Push2 Endura emulsion." },
  { id: "spektra-kodak-ultramax-400-endura", lutKey: "spektra_kodak_ultramax_400_endura", name: "Spektra Kodak Ultramax 400 Endura", shortName: "Ultramax 400", category: "film", description: "Spectral-modeled Kodak Ultramax 400 Endura emulsion." },
  { id: "spektra-kodak-verita-200d-2383", lutKey: "spektra_kodak_verita_200d_2383", name: "Spektra Kodak Verita 200D 2383", shortName: "Verita 200D", category: "cine", description: "Spectral-modeled Kodak Verita 200D 2383 emulsion.", defaultPrint: "kodak-2383" },
  { id: "spektra-kodak-vision3-200t-2383", lutKey: "spektra_kodak_vision3_200t_2383", name: "Spektra Kodak Vision3 200T 2383", shortName: "Vision3 200T", category: "cine", description: "Spectral-modeled Kodak Vision3 200T 2383 emulsion.", defaultPrint: "kodak-2383" },
  { id: "spektra-kodak-vision3-250d-2383", lutKey: "spektra_kodak_vision3_250d_2383", name: "Spektra Kodak Vision3 250D 2383", shortName: "Vision3 250D", category: "cine", description: "Spectral-modeled Kodak Vision3 250D 2383 emulsion.", defaultPrint: "kodak-2383" },
  { id: "spektra-kodak-vision3-500t-2383", lutKey: "spektra_kodak_vision3_500t_2383", name: "Spektra Kodak Vision3 500T 2383", shortName: "Vision3 500T", category: "cine", description: "Spectral-modeled Kodak Vision3 500T 2383 emulsion.", defaultPrint: "kodak-2383" },
  { id: "spektra-kodak-vision3-50d-2383", lutKey: "spektra_kodak_vision3_50d_2383", name: "Spektra Kodak Vision3 50D 2383", shortName: "Vision3 50D", category: "cine", description: "Spectral-modeled Kodak Vision3 50D 2383 emulsion.", defaultPrint: "kodak-2383" },
  { id: "spektra-fuji-provia-100f", lutKey: "spektra_fuji_provia_100f", name: "Spektra Fuji Provia 100F", shortName: "Provia 100F", category: "color", description: "Spectral-modeled Fuji Provia 100F emulsion." },
  { id: "spektra-fuji-velvia-100", lutKey: "spektra_fuji_velvia_100", name: "Spektra Fuji Velvia 100", shortName: "Velvia 100", category: "color", description: "Spectral-modeled Fuji Velvia 100 emulsion." },
  { id: "spektra-kodak-ektachrome-100", lutKey: "spektra_kodak_ektachrome_100", name: "Spektra Kodak Ektachrome 100", shortName: "Ektachrome 1", category: "color", description: "Spectral-modeled Kodak Ektachrome 100 emulsion." },
  { id: "spektra-kodak-kodachrome-64", lutKey: "spektra_kodak_kodachrome_64", name: "Spektra Kodak Kodachrome 64", shortName: "Kodachrome 64", category: "color", description: "Spectral-modeled Kodak Kodachrome 64 emulsion." },
];

export const BUILTIN_LOOKS: readonly FilmLook[] = [
  ORIGINAL_LOOK,
  ...CORE_LOOKS,
  ...DEHANCER_LOOKS,
];

export type LookFilterTab = 'all' | 'favs' | 'dehancer' | 'film' | 'cine' | 'color' | 'bw' | 'custom';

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
