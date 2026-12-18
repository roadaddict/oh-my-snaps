export const ADJ_DEFAULTS: Record<string, number> = {
  'sharp-detail': 50,
  'sharp-radius': 1,
  'mix-rr': 100,
  'mix-gg': 100,
  'mix-bb': 100,
};

export interface RtColourBlock {
  mix: number[];
  lab: { lightness: number; contrast: number; chroma: number };
  tone: { sa: number; sb: number; ha: number; hb: number };
}

export function rtColourBlock(v: Record<string, unknown> | null | undefined): RtColourBlock {
  const g = (k: string) => {
    const raw = v && v[k] != null ? Number(v[k]) : ADJ_DEFAULTS[k] || 0;
    return isFinite(raw) ? raw : ADJ_DEFAULTS[k] || 0;
  };
  return {
    mix: ['rr', 'rg', 'rb', 'gr', 'gg', 'gb', 'br', 'bg', 'bb'].map((k) => g('mix-' + k) / 100),
    lab: {
      lightness: g('lab-l') / 100,
      contrast: g('lab-con') / 100,
      chroma: g('lab-chroma') / 100,
    },
    tone: {
      sa: g('tone-sa') / 100,
      sb: g('tone-sb') / 100,
      ha: g('tone-ha') / 100,
      hb: g('tone-hb') / 100,
    },
  };
}

export function rtColourUniforms(
  rt: Partial<RtColourBlock> | null | undefined,
  enabled: boolean,
): {
  rtMixOn: number;
  rtMixR: number[];
  rtMixG: number[];
  rtMixB: number[];
  rtLabOn: number;
  rtLab: number[];
  rtToneS: number[];
  rtToneH: number[];
} {
  const I = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const m = (rt && rt.mix) || I;
  const L = (rt && rt.lab) || { lightness: 0, contrast: 0, chroma: 0 };
  const T = (rt && rt.tone) || { sa: 0, sb: 0, ha: 0, hb: 0 };
  const mixOn = !!enabled && m.some((x, i) => x !== I[i]);
  const lab = [L.lightness || 0, L.contrast || 0, L.chroma || 0];
  const tone = [T.sa || 0, T.sb || 0, T.ha || 0, T.hb || 0];
  const labOn = !!enabled && (lab.some((x) => x !== 0) || tone.some((x) => x !== 0));
  return {
    rtMixOn: mixOn ? 1 : 0,
    rtMixR: m.slice(0, 3),
    rtMixG: m.slice(3, 6),
    rtMixB: m.slice(6, 9),
    rtLabOn: labOn ? 1 : 0,
    rtLab: lab,
    rtToneS: tone.slice(0, 2),
    rtToneH: tone.slice(2, 4),
  };
}
