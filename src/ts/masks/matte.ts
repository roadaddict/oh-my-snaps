export function _boxFilterMean(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const cs = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let rowSum = 0;
    for (let x = 0; x < w; x++) {
      rowSum += src[y * w + x];
      cs[(y + 1) * (w + 1) + (x + 1)] = cs[y * (w + 1) + (x + 1)] + rowSum;
    }
  }
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r);
    const y1 = Math.min(h - 1, y + r);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r);
      const x1 = Math.min(w - 1, x + r);
      const area = (x1 - x0 + 1) * (y1 - y0 + 1);
      out[y * w + x] =
        (cs[(y1 + 1) * (w + 1) + (x1 + 1)] -
          cs[y0 * (w + 1) + (x1 + 1)] -
          cs[(y1 + 1) * (w + 1) + x0] +
          cs[y0 * (w + 1) + x0]) /
        area;
    }
  }
  return out;
}

export function _guidedFilter(
  guide: Float32Array,
  input: Float32Array,
  w: number,
  h: number,
  r: number,
  eps: number,
): Float32Array {
  const meanI = _boxFilterMean(guide, w, h, r);
  const meanP = _boxFilterMean(input, w, h, r);
  const n = w * h;
  const II = new Float32Array(n);
  const IP = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    II[i] = guide[i] * guide[i];
    IP[i] = guide[i] * input[i];
  }
  const meanII = _boxFilterMean(II, w, h, r);
  const meanIP = _boxFilterMean(IP, w, h, r);
  const a = new Float32Array(n);
  const b = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const varI = meanII[i] - meanI[i] * meanI[i];
    const covIp = meanIP[i] - meanI[i] * meanP[i];
    a[i] = covIp / (varI + eps);
    b[i] = meanP[i] - a[i] * meanI[i];
  }
  const meanA = _boxFilterMean(a, w, h, r);
  const meanB = _boxFilterMean(b, w, h, r);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = meanA[i] * guide[i] + meanB[i];
  return out;
}

export function _samDilateBinary(mask: ArrayLike<number>, w: number, h: number, r: number): Uint8Array {
  const a = new Uint8Array(mask.length);
  const b = new Uint8Array(mask.length);
  for (let i = 0; i < mask.length; i++) a[i] = mask[i] > 127 ? 1 : 0;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let last = -1e9;
    const d = new Int32Array(w).fill(1e9);
    for (let x = 0; x < w; x++) {
      if (a[row + x]) last = x;
      d[x] = x - last;
    }
    last = 1e9;
    for (let x = w - 1; x >= 0; x--) {
      if (a[row + x]) last = x;
      d[x] = Math.min(d[x], last - x);
    }
    for (let x = 0; x < w; x++) b[row + x] = d[x] <= r ? 1 : 0;
  }
  const o = new Uint8Array(mask.length);
  for (let x = 0; x < w; x++) {
    const d = new Int32Array(h).fill(1e9);
    let last = -1e9;
    for (let y = 0; y < h; y++) {
      if (b[y * w + x]) last = y;
      d[y] = y - last;
    }
    last = 1e9;
    for (let y = h - 1; y >= 0; y--) {
      if (b[y * w + x]) last = y;
      d[y] = Math.min(d[y], last - y);
    }
    for (let y = 0; y < h; y++) o[y * w + x] = d[y] <= r ? 1 : 0;
  }
  return o;
}

export function _samMatteCore(
  mask: ArrayLike<number>,
  w: number,
  h: number,
  rgba: ArrayLike<number>,
  opt?: { band?: number },
): Uint8ClampedArray {
  const n = w * h;
  const m01 = new Float32Array(n);
  const hard = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    m01[i] = mask[i] / 255;
    hard[i] = mask[i] > 127 ? 255 : 0;
  }
  const inv = new Uint8Array(n);
  for (let i = 0; i < n; i++) inv[i] = hard[i] ? 0 : 255;
  const scale = Math.max(w, h) / 1024;
  const band = opt && opt.band;
  const RE = band || Math.max(2, Math.round(5 * scale));
  const RD = band || Math.max(3, Math.round(14 * scale));
  const nearBg = _samDilateBinary(inv, w, h, RE);
  const nearFg = _samDilateBinary(hard, w, h, RD);
  const fg = new Float32Array(n);
  const bg = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    fg[i] = nearBg[i] ? 0 : 1;
    bg[i] = nearFg[i] ? 0 : 1;
  }
  const ch = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    ch[0][i] = rgba[j] / 255;
    ch[1][i] = rgba[j + 1] / 255;
    ch[2][i] = rgba[j + 2] / 255;
  }
  const stats = (r: number) => {
    const nf = _boxFilterMean(fg, w, h, r);
    const nb = _boxFilterMean(bg, w, h, r);
    const F: Float32Array[] = [];
    const B: Float32Array[] = [];
    for (let c = 0; c < 3; c++) {
      const f = new Float32Array(n);
      const b = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        f[i] = ch[c][i] * fg[i];
        b[i] = ch[c][i] * bg[i];
      }
      F.push(_boxFilterMean(f, w, h, r));
      B.push(_boxFilterMean(b, w, h, r));
    }
    return { nf, nb, F, B };
  };
  const near = stats(band ? Math.round(band * 1.5) : Math.max(4, Math.round(10 * scale)));
  const far = stats(band ? band * 4 : Math.max(12, Math.round(36 * scale)));
  const gray = new Float32Array(n);
  for (let i = 0; i < n; i++) gray[i] = 0.2126 * ch[0][i] + 0.7152 * ch[1][i] + 0.0722 * ch[2][i];
  const fallback = _guidedFilter(gray, m01, w, h, Math.max(2, Math.round(4 * scale)), 2e-4);
  const alpha = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (fg[i]) {
      alpha[i] = 1;
      continue;
    }
    if (bg[i]) {
      alpha[i] = 0;
      continue;
    }
    const S = near.nf[i] > 0.01 && near.nb[i] > 0.01 ? near : far;
    if (S.nf[i] < 1e-4 || S.nb[i] < 1e-4) {
      alpha[i] = Math.min(1, Math.max(0, fallback[i]));
      continue;
    }
    let dd = 0;
    let num = 0;
    for (let c = 0; c < 3; c++) {
      const f = S.F[c][i] / S.nf[i];
      const b = S.B[c][i] / S.nb[i];
      const d = f - b;
      dd += d * d;
      num += (ch[c][i] - b) * d;
    }
    const aC = Math.min(1, Math.max(0, num / Math.max(dd, 1e-6)));
    const t = Math.min(1, Math.max(0, (dd - 0.004) / 0.016));
    const conf = t * t * (3 - 2 * t);
    alpha[i] = conf * aC + (1 - conf) * Math.min(1, Math.max(0, fallback[i]));
  }
  const smooth = _guidedFilter(gray, alpha, w, h, Math.max(1, Math.round(2 * scale)), 1e-4);
  const out = new Uint8ClampedArray(n);
  for (let i = 0; i < n; i++) {
    const v = fg[i] ? 1 : bg[i] ? 0 : Math.min(1, Math.max(0, smooth[i]));
    out[i] = v < 0.04 ? 0 : v * 255;
  }
  return out;
}

export function _skyMatte(
  prob: ArrayLike<number>,
  w: number,
  h: number,
  rgba: ArrayLike<number>,
  bandFrac: number,
): Uint8ClampedArray {
  return _samMatteCore(prob, w, h, rgba, { band: Math.max(3, Math.round(Math.max(w, h) * bandFrac)) });
}

export function _skyResample(
  src: Uint8ClampedArray,
  sw: number,
  sh: number,
  dw: number,
  dh: number,
): Uint8ClampedArray {
  if (sw === dw && sh === dh) return src;
  const out = new Uint8ClampedArray(dw * dh);
  for (let y = 0; y < dh; y++) {
    const fy = Math.max(0, Math.min(sh - 1, ((y + 0.5) * sh) / dh - 0.5));
    const y0 = fy | 0;
    const y1 = Math.min(sh - 1, y0 + 1);
    const ty = fy - y0;
    for (let x = 0; x < dw; x++) {
      const fx = Math.max(0, Math.min(sw - 1, ((x + 0.5) * sw) / dw - 0.5));
      const x0 = fx | 0;
      const x1 = Math.min(sw - 1, x0 + 1);
      const tx = fx - x0;
      const a = src[y0 * sw + x0] + (src[y0 * sw + x1] - src[y0 * sw + x0]) * tx;
      const b = src[y1 * sw + x0] + (src[y1 * sw + x1] - src[y1 * sw + x0]) * tx;
      out[y * dw + x] = a + (b - a) * ty;
    }
  }
  return out;
}
