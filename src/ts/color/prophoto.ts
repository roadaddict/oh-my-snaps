export const PROPHOTO_TO_XYZ_D50 = [
  0.7976749, 0.1351917, 0.0313534,
  0.2880402, 0.7118741, 0.0000857,
  0.0, 0.0, 0.82521,
] as const;

export const XYZ_D50_TO_D65_BRADFORD = [
  0.9555766, -0.0230393, 0.0631636,
  -0.0282895, 1.0099416, 0.0210077,
  0.0122982, -0.020483, 1.3299098,
] as const;

export const XYZ_D65_TO_SRGB_LINEAR = [
  3.2404542, -1.5371385, -0.4985314,
  -0.969266, 1.8760108, 0.041556,
  0.0556434, -0.2040259, 1.0572252,
] as const;

export function _mat3Mul(a: ArrayLike<number>, b: ArrayLike<number>): number[] {
  const r = new Array<number>(9);
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      let s = 0;
      for (let k = 0; k < 3; k++) s += a[i * 3 + k] * b[k * 3 + j];
      r[i * 3 + j] = s;
    }
  }
  return r;
}

export const PROPHOTO_LINEAR_TO_SRGB_LINEAR = _mat3Mul(
  XYZ_D65_TO_SRGB_LINEAR,
  _mat3Mul(XYZ_D50_TO_D65_BRADFORD, PROPHOTO_TO_XYZ_D50),
);

export function proPhotoDecodeTRC(v: number): number {
  return v < 0.03125 ? v / 16 : Math.pow(v, 1.8);
}

export function srgbEncodeTRC(v: number): number {
  const cl = Math.max(0, Math.min(1, v));
  return cl <= 0.0031308 ? cl * 12.92 : 1.055 * Math.pow(cl, 1 / 2.4) - 0.055;
}

export const PROPHOTO_DECODE_LUT = (() => {
  const t = new Float32Array(256);
  for (let i = 0; i < 256; i++) t[i] = proPhotoDecodeTRC(i / 255);
  return t;
})();

export function verifyProPhotoMatrix(): boolean {
  const m = PROPHOTO_LINEAR_TO_SRGB_LINEAR;
  const w = [m[0] + m[1] + m[2], m[3] + m[4] + m[5], m[6] + m[7] + m[8]];
  const off = Math.max(Math.abs(w[0] - 1), Math.abs(w[1] - 1), Math.abs(w[2] - 1));
  if (off > 0.001) {
    console.error('ProPhoto→sRGB matrix white-point self-check FAILED (off by', off, ') — conversion is disabled', w);
  }
  const ok = off <= 0.001;
  (globalThis as { _proPhotoMatrixOk?: boolean })._proPhotoMatrixOk = ok;
  return ok;
}

verifyProPhotoMatrix();

export function convertProPhotoRGBAtoSRGB(rgba: Uint8Array | Uint8ClampedArray): void {
  if (!(globalThis as { _proPhotoMatrixOk?: boolean })._proPhotoMatrixOk) return;
  const m = PROPHOTO_LINEAR_TO_SRGB_LINEAR;
  const lut = PROPHOTO_DECODE_LUT;
  for (let i = 0; i < rgba.length; i += 4) {
    const r = lut[rgba[i]];
    const g = lut[rgba[i + 1]];
    const b = lut[rgba[i + 2]];
    rgba[i] = (srgbEncodeTRC(m[0] * r + m[1] * g + m[2] * b) * 255 + 0.5) | 0;
    rgba[i + 1] = (srgbEncodeTRC(m[3] * r + m[4] * g + m[5] * b) * 255 + 0.5) | 0;
    rgba[i + 2] = (srgbEncodeTRC(m[6] * r + m[7] * g + m[8] * b) * 255 + 0.5) | 0;
  }
}
