export interface DcpProfileData {
  fm: ArrayLike<number>;
  tone: ArrayLike<number>;
  dims: ArrayLike<number>;
  look: ArrayLike<number>;
  enc?: number;
  baseOff: number;
}

export interface DcpFitParams {
  ev: number;
  gb: number;
  gr: number;
  sky?: boolean;
}

export const XYZ2PP = [1.3459433, -0.2556075, -0.0511118, -0.5445989, 1.5081673, 0.0205351, 0, 0, 1.2118128];
export const PP2SRGB = [2.0340758, -0.7273341, -0.3067418, -0.2288131, 1.2317301, -0.0029168, -0.0085698, -0.1532866, 1.1618564];

export function srgbG(x: number): number {
  return x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(Math.max(x, 0), 1 / 2.4) - 0.055;
}

export function bakeDcpLUT(dcp: DcpProfileData, fit: DcpFitParams, N = 65): { n: number; data: Float32Array<ArrayBuffer> } {
  const size = N || 65;
  const nh = dcp.dims[0];
  const ns = dcp.dims[1];
  const nv = dcp.dims[2];
  const tbl = dcp.look;
  const expo = Math.pow(2, fit.ev + dcp.baseOff);
  const TN = 4096;
  const toneL = new Float32Array(TN);
  {
    const p = dcp.tone;
    const np2 = p.length / 2;
    for (let i = 0; i < TN; i++) {
      const x = i / (TN - 1);
      let j = 1;
      while (j < np2 - 1 && p[2 * j] < x) j++;
      const x0 = p[2 * (j - 1)];
      const y0 = p[2 * (j - 1) + 1];
      const x1 = p[2 * j];
      const y1 = p[2 * j + 1];
      toneL[i] = x1 > x0 ? y0 + ((y1 - y0) * (x - x0)) / (x1 - x0) : y0;
    }
  }
  const tone = (v: number) => toneL[Math.round(Math.min(Math.max(v, 0), 1) * (TN - 1))];
  const out = new Float32Array(size * size * size * 3);
  let o = 0;
  for (let bi = 0; bi < size; bi++) {
    for (let gi = 0; gi < size; gi++) {
      for (let ri = 0; ri < size; ri++) {
        const cr = (ri / (size - 1)) * fit.gr;
        const cg = gi / (size - 1);
        const cb = (bi / (size - 1)) * fit.gb;
        const X = dcp.fm[0] * cr + dcp.fm[1] * cg + dcp.fm[2] * cb;
        const Y = dcp.fm[3] * cr + dcp.fm[4] * cg + dcp.fm[5] * cb;
        const Z = dcp.fm[6] * cr + dcp.fm[7] * cg + dcp.fm[8] * cb;
        let r = Math.max((XYZ2PP[0] * X + XYZ2PP[1] * Y + XYZ2PP[2] * Z) * expo, 0);
        let g = Math.max((XYZ2PP[3] * X + XYZ2PP[4] * Y + XYZ2PP[5] * Z) * expo, 0);
        let b = Math.max((XYZ2PP[6] * X + XYZ2PP[7] * Y + XYZ2PP[8] * Z) * expo, 0);
        const mx = Math.max(r, g, b);
        const mn = Math.min(r, g, b);
        const c = mx - mn;
        let h = 0;
        if (c > 1e-12) {
          if (mx === r) h = (((g - b) / c) % 6 + 6) % 6;
          else if (mx === g) h = (b - r) / c + 2;
          else h = (r - g) / c + 4;
          h *= 60;
        }
        let s = mx > 1e-12 ? c / mx : 0;
        let v = mx;
        const venc = Math.min(dcp.enc === 1 ? srgbG(v) : v, 1);
        const hi = (h / 360) * nh;
        const si = s * (ns - 1);
        const vi = venc * (nv - 1);
        const h0 = Math.floor(hi) % nh;
        const h1 = (h0 + 1) % nh;
        const hf = hi - Math.floor(hi);
        const s0 = Math.min(Math.floor(si), ns - 2);
        const sf = si - s0;
        const s1 = s0 + 1;
        const v0 = Math.min(Math.floor(vi), nv - 2);
        const vf = vi - v0;
        const v1 = v0 + 1;
        const idx = (vv: number, hh: number, ss: number) => 3 * ((vv * nh + hh) * ns + ss);
        let dh = 0;
        let ds = 1;
        let dv = 1;
        for (let k = 0; k < 3; k++) {
          const c00 = tbl[idx(v0, h0, s0) + k] * (1 - hf) + tbl[idx(v0, h1, s0) + k] * hf;
          const c01 = tbl[idx(v0, h0, s1) + k] * (1 - hf) + tbl[idx(v0, h1, s1) + k] * hf;
          const c10 = tbl[idx(v1, h0, s0) + k] * (1 - hf) + tbl[idx(v1, h1, s0) + k] * hf;
          const c11 = tbl[idx(v1, h0, s1) + k] * (1 - hf) + tbl[idx(v1, h1, s1) + k] * hf;
          const cc = (c00 * (1 - sf) + c01 * sf) * (1 - vf) + (c10 * (1 - sf) + c11 * sf) * vf;
          if (k === 0) dh = cc;
          else if (k === 1) ds = cc;
          else dv = cc;
        }
        h = (h + (dh % 360) + 360) % 360;
        s = Math.min(Math.max(s * ds, 0), 1);
        v = Math.max(v * dv, 0);
        const hh = h / 60;
        const i6 = Math.floor(hh) % 6;
        const f = hh - Math.floor(hh);
        const p2 = v * (1 - s);
        const q = v * (1 - s * f);
        const t = v * (1 - s * (1 - f));
        if (i6 === 0) {
          r = v;
          g = t;
          b = p2;
        } else if (i6 === 1) {
          r = q;
          g = v;
          b = p2;
        } else if (i6 === 2) {
          r = p2;
          g = v;
          b = t;
        } else if (i6 === 3) {
          r = p2;
          g = q;
          b = v;
        } else if (i6 === 4) {
          r = t;
          g = p2;
          b = v;
        } else {
          r = v;
          g = p2;
          b = q;
        }
        {
          let tr: number;
          let tg: number;
          let tb: number;
          if (r >= g) {
            if (g > b) {
              tr = tone(r);
              tb = tone(b);
              tg = r > b ? tb + ((tr - tb) * (g - b)) / (r - b) : tr;
            } else if (b > r) {
              tb = tone(b);
              tg = tone(g);
              tr = b > g ? tg + ((tb - tg) * (r - g)) / (b - g) : tb;
            } else {
              tr = tone(r);
              tg = tone(g);
              tb = r > g ? tg + ((tr - tg) * (b - g)) / (r - g) : tr;
            }
          } else {
            if (r > b) {
              tg = tone(g);
              tb = tone(b);
              tr = g > b ? tb + ((tg - tb) * (r - b)) / (g - b) : tg;
            } else if (b > g) {
              tb = tone(b);
              tr = tone(r);
              tg = b > r ? tr + ((tb - tr) * (g - r)) / (b - r) : tb;
            } else {
              tg = tone(g);
              tr = tone(r);
              tb = g > r ? tr + ((tg - tr) * (b - r)) / (g - r) : tg;
            }
          }
          r = tr;
          g = tg;
          b = tb;
        }
        const sr = Math.max(PP2SRGB[0] * r + PP2SRGB[1] * g + PP2SRGB[2] * b, 0);
        const sg = Math.max(PP2SRGB[3] * r + PP2SRGB[4] * g + PP2SRGB[5] * b, 0);
        const sb = Math.max(PP2SRGB[6] * r + PP2SRGB[7] * g + PP2SRGB[8] * b, 0);
        let gr2 = srgbG(sr);
        let gg2 = srgbG(sg);
        let gb2 = srgbG(sb);
        {
          const mx2 = Math.max(gr2, gg2, gb2);
          const mn2 = Math.min(gr2, gg2, gb2);
          const c2 = mx2 - mn2;
          let h2 = 0;
          if (c2 > 1e-12) {
            if (mx2 === gr2) h2 = (((gg2 - gb2) / c2) % 6 + 6) % 6;
            else if (mx2 === gg2) h2 = (gb2 - gr2) / c2 + 2;
            else h2 = (gr2 - gg2) / c2 + 4;
            h2 *= 60;
          }
          let s2 = mx2 > 1e-12 ? c2 / mx2 : 0;
          let v2 = mx2;
          const ss = (a: number, b2: number, x: number) => {
            const t = Math.min(Math.max((x - a) / Math.max(b2 - a, 1e-9), 0), 1);
            return t * t * (3 - 2 * t);
          };
          const dhh = Math.abs(((h2 - 215 + 180) % 360) - 180);
          const ghRaw = Math.min(Math.max(1 - dhh / 161.39, 0), 1);
          const gh = ghRaw * ghRaw * (3 - 2 * ghRaw);
          const gate = fit.sky ? gh * ss(0.1, 0.4986, s2) * (ss(0.45, 0.62, v2) * (1 - ss(0.9, 0.985, v2))) : 0;
          if (gate > 0) {
            v2 = Math.min(Math.max(v2 + 0.05322 * gate, 0), 1);
            s2 = Math.min(Math.max(s2 - 0.02173 * gate, 0), 1);
            const hh2 = h2 / 60;
            const i7 = Math.floor(hh2) % 6;
            const f2 = hh2 - Math.floor(hh2);
            const pp = v2 * (1 - s2);
            const qq = v2 * (1 - s2 * f2);
            const tt = v2 * (1 - s2 * (1 - f2));
            if (i7 === 0) {
              gr2 = v2;
              gg2 = tt;
              gb2 = pp;
            } else if (i7 === 1) {
              gr2 = qq;
              gg2 = v2;
              gb2 = pp;
            } else if (i7 === 2) {
              gr2 = pp;
              gg2 = v2;
              gb2 = tt;
            } else if (i7 === 3) {
              gr2 = pp;
              gg2 = qq;
              gb2 = v2;
            } else if (i7 === 4) {
              gr2 = tt;
              gg2 = pp;
              gb2 = v2;
            } else {
              gr2 = v2;
              gg2 = pp;
              gb2 = qq;
            }
          }
        }
        out[o++] = gr2;
        out[o++] = gg2;
        out[o++] = gb2;
      }
    }
  }
  return { n: size, data: out };
}
