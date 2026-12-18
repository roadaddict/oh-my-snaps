export function hlClippedMask(
  rgb: Float32Array,
  n: number,
  clip: ArrayLike<number>,
  thr: number,
): Uint8Array | null {
  const m = new Uint8Array(n);
  let any = 0;
  for (let i = 0; i < n; i++) {
    let k = 0;
    for (let c = 0; c < 3; c++) {
      if (rgb[3 * i + c] >= clip[c] * thr) k |= 1 << c;
    }
    m[i] = k;
    if (k) any = 1;
  }
  return any ? m : null;
}

export function hlPushPull(K: Float32Array, known: Uint8Array, w: number, h: number): void {
  const S: Float32Array[] = [];
  const W: Float32Array[] = [];
  const dims: [number, number][] = [];
  let s = new Float32Array(K);
  let wt = new Float32Array(w * h);
  let lw = w;
  let lh = h;
  for (let i = 0; i < w * h; i++) {
    if (known[i]) wt[i] = 1;
    else s[3 * i] = s[3 * i + 1] = s[3 * i + 2] = 0;
  }
  S.push(s);
  W.push(wt);
  dims.push([lw, lh]);
  while (lw > 1 || lh > 1) {
    const nw = Math.ceil(lw / 2);
    const nh = Math.ceil(lh / 2);
    const ns = new Float32Array(3 * nw * nh);
    const nwt = new Float32Array(nw * nh);
    for (let y = 0; y < lh; y++) {
      for (let x = 0; x < lw; x++) {
        const i = y * lw + x;
        const j = (y >> 1) * nw + (x >> 1);
        if (!wt[i]) continue;
        nwt[j] += wt[i];
        ns[3 * j] += s[3 * i];
        ns[3 * j + 1] += s[3 * i + 1];
        ns[3 * j + 2] += s[3 * i + 2];
      }
    }
    s = ns;
    wt = nwt;
    lw = nw;
    lh = nh;
    S.push(s);
    W.push(wt);
    dims.push([lw, lh]);
  }
  if (!W[W.length - 1][0]) return;
  let V = new Float32Array(3);
  for (let c = 0; c < 3; c++) V[c] = S[S.length - 1][c] / W[W.length - 1][0];
  for (let l = S.length - 2; l >= 0; l--) {
    const [cw, ch] = dims[l];
    const [pw, ph] = dims[l + 1];
    const sl = S[l];
    const wl = W[l];
    const nv = new Float32Array(3 * cw * ch);
    const last = l === 0;
    for (let y = 0; y < ch; y++) {
      const fy = Math.min(ph - 1, Math.max(0, (y + 0.5) / 2 - 0.5));
      const y0 = Math.floor(fy);
      const y1 = Math.min(ph - 1, y0 + 1);
      const ty = fy - y0;
      for (let x = 0; x < cw; x++) {
        const i = y * cw + x;
        if (wl[i]) {
          const iw = 1 / wl[i];
          nv[3 * i] = sl[3 * i] * iw;
          nv[3 * i + 1] = sl[3 * i + 1] * iw;
          nv[3 * i + 2] = sl[3 * i + 2] * iw;
          continue;
        }
        const fx = Math.min(pw - 1, Math.max(0, (x + 0.5) / 2 - 0.5));
        const x0 = Math.floor(fx);
        const x1 = Math.min(pw - 1, x0 + 1);
        const tx = fx - x0;
        const a = y0 * pw + x0;
        const b = y0 * pw + x1;
        const c2 = y1 * pw + x0;
        const d = y1 * pw + x1;
        for (let c = 0; c < 3; c++) {
          nv[3 * i + c] =
            (V[3 * a + c] * (1 - tx) + V[3 * b + c] * tx) * (1 - ty) +
            (V[3 * c2 + c] * (1 - tx) + V[3 * d + c] * tx) * ty;
        }
        if (last) {
          K[3 * i] = nv[3 * i];
          K[3 * i + 1] = nv[3 * i + 1];
          K[3 * i + 2] = nv[3 * i + 2];
          known[i] = 1;
        }
      }
    }
    V = nv;
  }
}

export function hlLabel(M: Uint8Array, w: number, h: number): { L: Int32Array; count: number } {
  const L = new Int32Array(w * h);
  const st = new Int32Array(w * h);
  let count = 0;
  for (let s0 = 0; s0 < w * h; s0++) {
    if (!M[s0] || L[s0]) continue;
    count++;
    let sp = 0;
    st[sp++] = s0;
    L[s0] = count;
    while (sp) {
      const p = st[--sp];
      const px = p % w;
      const py = (p / w) | 0;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = py + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = px + dx;
          if (xx < 0 || xx >= w) continue;
          const q = yy * w + xx;
          if (M[q] && !L[q]) {
            L[q] = count;
            st[sp++] = q;
          }
        }
      }
    }
  }
  return { L, count };
}

export function hlReconstruct(
  rgb: Float32Array,
  w: number,
  h: number,
  clip: ArrayLike<number>,
  mode: string | null | undefined,
  opts?: { threshold?: number },
): Float32Array {
  const o = opts || {};
  const n = w * h;
  const thr = o.threshold || 0.995;
  if (!mode || mode === 'clip') return rgb;
  if (mode === 'blend') {
    const lo = 0.8 * thr;
    let out: Float32Array | null = null;
    for (let i = 0; i < n; i++) {
      let r = 0;
      let mx = 0;
      for (let c = 0; c < 3; c++) {
        const v = rgb[3 * i + c];
        r = Math.max(r, v / clip[c]);
        mx = Math.max(mx, v);
      }
      if (r <= lo) continue;
      if (!out) out = new Float32Array(rgb);
      const t = Math.min(1, (r - lo) / (thr - lo));
      for (let c = 0; c < 3; c++) out[3 * i + c] = rgb[3 * i + c] + (mx - rgb[3 * i + c]) * t;
    }
    return out || rgb;
  }
  const M = hlClippedMask(rgb, n, clip, thr);
  if (!M) return rgb;
  const out = new Float32Array(rgb);
  if (mode === 'propagate') {
    const K = new Float32Array(3 * n);
    const known = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      if (!M[i]) {
        const s = (rgb[3 * i] + rgb[3 * i + 1] + rgb[3 * i + 2]) / 3;
        if (s > 0) {
          for (let c = 0; c < 3; c++) K[3 * i + c] = rgb[3 * i + c] / s;
          known[i] = 1;
        }
      }
    }
    hlPushPull(K, known, w, h);
    for (let i = 0; i < n; i++) {
      const k = M[i];
      if (!k) continue;
      const kr = known[i] ? [K[3 * i], K[3 * i + 1], K[3 * i + 2]] : [1, 1, 1];
      let lvl = 0;
      let u = 0;
      for (let c = 0; c < 3; c++) {
        if (!(k & (1 << c)) && kr[c] > 0) {
          lvl += rgb[3 * i + c] / kr[c];
          u++;
        }
      }
      if (u) lvl /= u;
      else {
        for (let c = 0; c < 3; c++) {
          if (kr[c] > 0) lvl = Math.max(lvl, rgb[3 * i + c] / kr[c]);
        }
      }
      for (let c = 0; c < 3; c++) {
        if (k & (1 << c)) out[3 * i + c] = Math.max(rgb[3 * i + c], kr[c] * lvl);
      }
    }
    return out;
  }
  if (mode === 'opposed') {
    const cb = Math.cbrt;
    const { L, count } = hlLabel(M, w, h);
    const gs = [0, 0, 0];
    const gc = [0, 0, 0];
    const rs = new Float64Array(3 * (count + 1));
    const rc = new Float64Array(3 * (count + 1));
    const seen = new Int32Array(count + 1);
    let stamp = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (M[i]) continue;
        let near = 0;
        stamp++;
        const labs: number[] = [];
        for (let dy = -2; dy <= 2; dy++) {
          const yy = y + dy;
          if (yy < 0 || yy >= h) continue;
          for (let dx = -2; dx <= 2; dx++) {
            const xx = x + dx;
            if (xx < 0 || xx >= w) continue;
            const j = yy * w + xx;
            if (M[j]) {
              near |= M[j];
              const l = L[j];
              if (seen[l] !== stamp) {
                seen[l] = stamp;
                labs.push(l);
              }
            }
          }
        }
        if (!near) continue;
        const q = [cb(rgb[3 * i]), cb(rgb[3 * i + 1]), cb(rgb[3 * i + 2])];
        for (let c = 0; c < 3; c++) {
          if (near & (1 << c)) {
            const v = q[c] - (q[(c + 1) % 3] + q[(c + 2) % 3]) / 2;
            gs[c] += v;
            gc[c]++;
            for (const l of labs) {
              rs[3 * l + c] += v;
              rc[3 * l + c]++;
            }
          }
        }
      }
    }
    const chroma = new Float64Array(3 * (count + 1));
    for (let l = 1; l <= count; l++) {
      for (let c = 0; c < 3; c++) {
        chroma[3 * l + c] = rc[3 * l + c] >= 8 ? rs[3 * l + c] / rc[3 * l + c] : gc[c] ? gs[c] / gc[c] : 0;
      }
    }
    for (let i = 0; i < n; i++) {
      const k = M[i];
      if (!k) continue;
      const q = [cb(rgb[3 * i]), cb(rgb[3 * i + 1]), cb(rgb[3 * i + 2])];
      const l = L[i];
      for (let c = 0; c < 3; c++) {
        if (k & (1 << c)) {
          const e = (q[(c + 1) % 3] + q[(c + 2) % 3]) / 2 + chroma[3 * l + c];
          out[3 * i + c] = Math.max(rgb[3 * i + c], e > 0 ? e * e * e : 0);
        }
      }
    }
    return out;
  }
  throw new Error('hlReconstruct: unknown mode ' + mode);
}

export function drcRetinexHalo(sigmas: number[]): number {
  return 2 * Math.max(...sigmas.map((s) => Math.max(1, Math.round(s))));
}

export function drcBoxMean(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  const k = 1 / (2 * r + 1);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let a = 0;
      for (let i = -r; i <= r; i++) {
        const xx = x + i < 0 ? 0 : x + i >= w ? w - 1 : x + i;
        a += src[y * w + xx];
      }
      tmp[y * w + x] = a * k;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let a = 0;
      for (let i = -r; i <= r; i++) {
        const yy = y + i < 0 ? 0 : y + i >= h ? h - 1 : y + i;
        a += tmp[yy * w + x];
      }
      out[y * w + x] = a * k;
    }
  }
  return out;
}

export function drcGuided(I: Float32Array, w: number, h: number, r: number, eps: number): Float32Array {
  const n = w * h;
  const II = new Float32Array(n);
  for (let i = 0; i < n; i++) II[i] = I[i] * I[i];
  const m = drcBoxMean(I, w, h, r);
  const m2 = drcBoxMean(II, w, h, r);
  const A = new Float32Array(n);
  const B = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const v = Math.max(0, m2[i] - m[i] * m[i]);
    const a = v / (v + eps);
    A[i] = a;
    B[i] = (1 - a) * m[i];
  }
  const ma = drcBoxMean(A, w, h, r);
  const mb = drcBoxMean(B, w, h, r);
  const q = new Float32Array(n);
  for (let i = 0; i < n; i++) q[i] = ma[i] * I[i] + mb[i];
  return q;
}

export interface RetinexOptions {
  sigmas?: number[];
  eps?: number;
  gfEps?: number;
  shadows?: number;
  highlights?: number;
  anchor?: number;
  maxGain?: number;
}

export function drcRetinexBase(Y: Float32Array, w: number, h: number, o: RetinexOptions): Float32Array<ArrayBuffer> {
  const sig = o.sigmas || [15, 80, 250];
  const eps = o.eps || 1e-4;
  const ge = o.gfEps || 0.04;
  const I = new Float32Array(w * h);
  for (let i = 0; i < I.length; i++) I[i] = Math.log(Y[i] + eps);
  const L = new Float32Array(w * h);
  for (const s of sig) {
    const b = drcGuided(I, w, h, Math.max(1, Math.round(s)), ge);
    for (let i = 0; i < L.length; i++) L[i] += b[i] / sig.length;
  }
  return L;
}

export function drcRetinex(Y: Float32Array, w: number, h: number, o: RetinexOptions): Float32Array | null {
  const sh = o.shadows || 0;
  const hl = o.highlights || 0;
  if (!sh && !hl) return null;
  if (!(o.anchor! > 0)) throw new Error('drcRetinex: anchor (whole-image statistic) required');
  const lim = Math.log(o.maxGain || 4);
  const la = Math.log(o.anchor!);
  const L = drcRetinexBase(Y, w, h, o);
  const g = new Float32Array(w * h);
  for (let i = 0; i < g.length; i++) {
    const d = L[i] - la;
    let lg = -(d < 0 ? sh : hl) * d;
    lg = lg > lim ? lim : lg < -lim ? -lim : lg;
    g[i] = Math.exp(lg);
  }
  return g;
}

export function drcBuildMap(
  rgba: ArrayLike<number>,
  w: number,
  h: number,
): { data: Float32Array<ArrayBuffer>; w: number; h: number } {
  const n = w * h;
  const lin = new Float32Array(256);
  const Y = new Float32Array(n);
  for (let i = 0; i < 256; i++) {
    const c = i / 255;
    lin[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }
  for (let i = 0; i < n; i++) {
    Y[i] = 0.2126 * lin[rgba[4 * i]] + 0.7152 * lin[rgba[4 * i + 1]] + 0.0722 * lin[rgba[4 * i + 2]];
  }
  const eps = 1e-4;
  let m = 0;
  for (let i = 0; i < n; i++) m += Math.log(Y[i] + eps);
  m /= n;
  const L = drcRetinexBase(Y, w, h, { sigmas: [0.0025 * w, 0.0133 * w, 0.04 * w], eps });
  for (let i = 0; i < n; i++) L[i] -= m;
  return { data: L, w, h };
}

export function hlRGBA(
  rgba: Uint8ClampedArray,
  w: number,
  h: number,
  mode: string,
): { data: Uint8ClampedArray<ArrayBuffer>; changed: number } {
  const WIN = 1536;
  const OV = 96;
  const lin = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    const c = i / 255;
    lin[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }
  const enc = (v: number) => {
    const c = v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
    return c <= 0 ? 0 : c >= 1 ? 255 : Math.round(c * 255);
  };
  const out = new Uint8ClampedArray(rgba);
  let changed = 0;
  for (let cy = 0; cy < h; cy += WIN) {
    for (let cx = 0; cx < w; cx += WIN) {
      const cx1 = Math.min(w, cx + WIN);
      const cy1 = Math.min(h, cy + WIN);
      let any = false;
      for (let y = cy; y < cy1 && !any; y++) {
        for (let x = cx; x < cx1; x++) {
          const o = 4 * (y * w + x);
          if (rgba[o] === 255 || rgba[o + 1] === 255 || rgba[o + 2] === 255) {
            any = true;
            break;
          }
        }
      }
      if (!any) continue;
      const x0 = Math.max(0, cx - OV);
      const y0 = Math.max(0, cy - OV);
      const x1 = Math.min(w, cx1 + OV);
      const y1 = Math.min(h, cy1 + OV);
      const ww = x1 - x0;
      const wh = y1 - y0;
      const f = new Float32Array(3 * ww * wh);
      for (let y = 0; y < wh; y++) {
        for (let x = 0; x < ww; x++) {
          const o = 4 * ((y0 + y) * w + x0 + x);
          const j = 3 * (y * ww + x);
          f[j] = lin[rgba[o]];
          f[j + 1] = lin[rgba[o + 1]];
          f[j + 2] = lin[rgba[o + 2]];
        }
      }
      const r = hlReconstruct(f, ww, wh, [1, 1, 1], mode, { threshold: 0.995 });
      if (r === f) continue;
      const dist = new Uint16Array(ww * wh);
      const BIG = 65000;
      for (let y = 0; y < wh; y++) {
        for (let x = 0; x < ww; x++) {
          const o = 4 * ((y0 + y) * w + x0 + x);
          dist[y * ww + x] = rgba[o] === 255 || rgba[o + 1] === 255 || rgba[o + 2] === 255 ? BIG : 0;
        }
      }
      for (let y = 0; y < wh; y++) {
        for (let x = 0; x < ww; x++) {
          const i = y * ww + x;
          if (!dist[i]) continue;
          let d = dist[i];
          if (x > 0 && dist[i - 1] + 1 < d) d = dist[i - 1] + 1;
          if (y > 0 && dist[i - ww] + 1 < d) d = dist[i - ww] + 1;
          dist[i] = d;
        }
      }
      for (let y = wh - 1; y >= 0; y--) {
        for (let x = ww - 1; x >= 0; x--) {
          const i = y * ww + x;
          let d = dist[i];
          if (x < ww - 1 && dist[i + 1] + 1 < d) d = dist[i + 1] + 1;
          if (y < wh - 1 && dist[i + ww] + 1 < d) d = dist[i + ww] + 1;
          dist[i] = d;
        }
      }
      const R = Math.max(6, 0.005 * Math.max(w, h));
      for (let y = cy; y < cy1; y++) {
        for (let x = cx; x < cx1; x++) {
          const j = 3 * ((y - y0) * ww + (x - x0));
          const o = 4 * (y * w + x);
          if (r[j] === f[j] && r[j + 1] === f[j + 1] && r[j + 2] === f[j + 2]) continue;
          const satCount = (rgba[o] === 255 ? 1 : 0) + (rgba[o + 1] === 255 ? 1 : 0) + (rgba[o + 2] === 255 ? 1 : 0);
          if (satCount < 2) continue;
          const d = dist[(y - y0) * ww + (x - x0)];
          const k = d <= R / 2 ? 1 : d >= R ? 0 : (R - d) / (R / 2);
          if (k <= 0) continue;
          let a = f[j] + (r[j] - f[j]) * k;
          let b = f[j + 1] + (r[j + 1] - f[j + 1]) * k;
          let c = f[j + 2] + (r[j + 2] - f[j + 2]) * k;
          const mx = Math.max(a, b, c);
          if (mx > 1) {
            a /= mx;
            b /= mx;
            c /= mx;
          }
          const na = enc(a);
          const nb = enc(b);
          const nc = enc(c);
          if (na !== out[o] || nb !== out[o + 1] || nc !== out[o + 2]) {
            out[o] = na;
            out[o + 1] = nb;
            out[o + 2] = nc;
            changed++;
          }
        }
      }
    }
  }
  return { data: out, changed };
}
