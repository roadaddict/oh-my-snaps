export function s2l(v: number): number {
  const clamped = Math.max(0, Math.min(1, v));
  return clamped <= 0.04045 ? clamped / 12.92 : Math.pow((clamped + 0.055) / 1.055, 2.4);
}

export function l2s(v: number): number {
  const clamped = Math.max(0, Math.min(1, v));
  return clamped <= 0.0031308 ? clamped * 12.92 : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
}

// OKLAB (Bjorn Ottosson) — JS mirror of GLSL_OKLAB; must stay identical to shader math.
export function _okCbrt(x: number): number {
  return Math.sign(x) * Math.pow(Math.abs(x), 1 / 3);
}

export function rgb2oklab(r: number, g: number, b: number): [number, number, number] {
  const R = s2l(r);
  const G = s2l(g);
  const B = s2l(b);
  const l = 0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B;
  const m = 0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B;
  const s2 = 0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B;
  const l_ = _okCbrt(l);
  const m_ = _okCbrt(m);
  const s_ = _okCbrt(s2);
  return [
    0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_,
    1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_,
    0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_,
  ];
}

export function rgb2oklch(r: number, g: number, b: number): [number, number, number] {
  const [L, a, b2] = rgb2oklab(r, g, b);
  const C = Math.hypot(a, b2);
  let h = Math.atan2(b2, a) / (2 * Math.PI);
  if (h < 0) h += 1;
  return [h, C, L];
}

export function oklch2rgb(h: number, C: number, L: number): [number, number, number] {
  const a = C * Math.cos(h * 2 * Math.PI);
  const b2 = C * Math.sin(h * 2 * Math.PI);
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b2;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b2;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b2;
  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s2 = s_ * s_ * s_;
  return [
    l2s(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s2),
    l2s(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s2),
    l2s(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s2),
  ];
}
