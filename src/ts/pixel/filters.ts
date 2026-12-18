export function _boxFilterJS(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let s = 0;
    const first = Math.min(w - 1, r);
    for (let k = 0; k <= first; k++) s += src[row + k];
    for (let x = 0; x < w; x++) {
      const x0 = x - r < 0 ? 0 : x - r;
      const x1 = x + r > w - 1 ? w - 1 : x + r;
      tmp[row + x] = s / (x1 - x0 + 1);
      const add = x + 1 + r;
      const rem = x - r;
      if (add <= w - 1) s += src[row + add];
      if (rem >= 0) s -= src[row + rem];
    }
  }
  for (let x = 0; x < w; x++) {
    let s = 0;
    const first = Math.min(h - 1, r);
    for (let k = 0; k <= first; k++) s += tmp[k * w + x];
    for (let y = 0; y < h; y++) {
      const y0 = y - r < 0 ? 0 : y - r;
      const y1 = y + r > h - 1 ? h - 1 : y + r;
      out[y * w + x] = s / (y1 - y0 + 1);
      const add = y + 1 + r;
      const rem = y - r;
      if (add <= h - 1) s += tmp[add * w + x];
      if (rem >= 0) s -= tmp[rem * w + x];
    }
  }
  return out;
}

export function _mskGuidedFilter(
  d: ArrayLike<number>,
  px: ArrayLike<number>,
  w: number,
  h: number,
): Uint8ClampedArray<ArrayBuffer> {
  const I = new Float32Array(w * h);
  const P = new Float32Array(w * h);
  for (let j = 0; j < w * h; j++) {
    I[j] = (0.2126 * d[j * 4] + 0.7152 * d[j * 4 + 1] + 0.0722 * d[j * 4 + 2]) / 255;
    P[j] = (px[j] || 0) / 255;
  }
  const R = 8;
  const EPS = 1e-4;
  const meanI = _boxFilterJS(I, w, h, R);
  const meanP = _boxFilterJS(P, w, h, R);
  const IP = new Float32Array(w * h);
  const II = new Float32Array(w * h);
  for (let j = 0; j < w * h; j++) {
    IP[j] = I[j] * P[j];
    II[j] = I[j] * I[j];
  }
  const corrIP = _boxFilterJS(IP, w, h, R);
  const corrII = _boxFilterJS(II, w, h, R);
  const a = new Float32Array(w * h);
  const b = new Float32Array(w * h);
  for (let j = 0; j < w * h; j++) {
    const varI = corrII[j] - meanI[j] * meanI[j];
    const covIP = corrIP[j] - meanI[j] * meanP[j];
    a[j] = covIP / (varI + EPS);
    b[j] = meanP[j] - a[j] * meanI[j];
  }
  const meanA = _boxFilterJS(a, w, h, R);
  const meanB = _boxFilterJS(b, w, h, R);
  const out = new Uint8ClampedArray(w * h);
  for (let j = 0; j < w * h; j++) out[j] = Math.max(0, Math.min(255, Math.round((meanA[j] * I[j] + meanB[j]) * 255)));
  return out;
}

export function unsharpRGBA(
  src: Uint8ClampedArray,
  w: number,
  h: number,
  amt: number,
): Uint8ClampedArray<ArrayBuffer> {
  const d = new Uint8ClampedArray(src);
  for (let y = 0; y < h; y++) {
    const yUp = (y > 0 ? y - 1 : y) * w;
    const yDn = (y < h - 1 ? y + 1 : y) * w;
    const yc = y * w;
    for (let x = 0; x < w; x++) {
      const xL = x > 0 ? x - 1 : x;
      const xR = x < w - 1 ? x + 1 : x;
      const i = (yc + x) * 4;
      const iU = (yUp + x) * 4;
      const iD = (yDn + x) * 4;
      const iL = (yc + xL) * 4;
      const iR = (yc + xR) * 4;
      for (let c = 0; c < 3; c++) {
        const v = src[i + c];
        const nb = (src[iU + c] + src[iD + c] + src[iL + c] + src[iR + c]) * 0.25;
        d[i + c] = v + (v - nb) * amt;
      }
    }
  }
  return d;
}
