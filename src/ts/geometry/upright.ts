export interface UprightSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  len: number;
}

export function _upLogGamma(x: number): number {
  if (x > 15) {
    return (
      0.918938533204673 +
      (x - 0.5) * Math.log(x) -
      x +
      0.5 * x * Math.log(x * Math.sinh(1 / x) + 1 / (810 * Math.pow(x, 6)))
    );
  }
  const q = [75122.633153, 80916.6278952, 36308.2951477, 8687.24529705, 1168.92649479, 83.8676043424, 2.50662827511];
  let a = (x + 0.5) * Math.log(x + 5.5) - (x + 5.5);
  let b = 0;
  for (let n = 0; n < 7; n++) {
    a -= Math.log(x + n);
    b += q[n] * Math.pow(x, n);
  }
  return a + Math.log(b);
}

export function _upLogBinTail(n: number, k: number, p: number): number {
  if (k <= 0) return 0;
  if (k > n) return -Infinity;
  const lt = (i: number) =>
    _upLogGamma(n + 1) - _upLogGamma(i + 1) - _upLogGamma(n - i + 1) + i * Math.log(p) + (n - i) * Math.log(1 - p);
  const m = lt(k);
  let sum = 1;
  let term = 1;
  for (let i = k + 1; i <= n; i++) {
    term *= ((n - i + 1) / i) * (p / (1 - p));
    sum += term;
    if (term < sum * 1e-12) break;
  }
  return (m + Math.log(sum)) / Math.LN10;
}

export function _upRectLogNFA(
  mag: Float32Array,
  ang: Float32Array,
  w: number,
  h: number,
  mx: number,
  my: number,
  ux: number,
  uy: number,
  rth: number,
  lo: number,
  hi: number,
  reg: number[],
  THR: number,
  TAU: number,
  thick: number,
): number {
  const logNT = 2.5 * (Math.log10(w) + Math.log10(h)) + Math.log10(11);
  const p = TAU / Math.PI;
  let olo = Infinity;
  let ohi = -Infinity;
  for (const q of reg) {
    const o = -(q % w - mx) * uy + (((q / w) | 0) - my) * ux;
    if (o < olo) olo = o;
    if (o > ohi) ohi = o;
  }
  const rw = Math.max(1, Math.min(ohi - olo, Math.sqrt(12) * (thick || 0)));
  olo = Math.max(olo, -rw / 2);
  ohi = Math.min(ohi, rw / 2);
  const adiff = (a: number, b: number) => {
    const d = Math.abs(a - b) % (2 * Math.PI);
    return d > Math.PI ? 2 * Math.PI - d : d;
  };
  const nfa = (wlo: number, whi: number) => {
    const x0 = Math.floor(Math.min(mx + lo * ux - wlo * uy, mx + hi * ux - wlo * uy, mx + lo * ux - whi * uy, mx + hi * ux - whi * uy)) - 1;
    const x1 = Math.ceil(Math.max(mx + lo * ux - wlo * uy, mx + hi * ux - wlo * uy, mx + lo * ux - whi * uy, mx + hi * ux - whi * uy)) + 1;
    const y0 = Math.floor(Math.min(my + lo * uy + wlo * ux, my + hi * uy + wlo * ux, my + lo * uy + whi * ux, my + hi * uy + whi * ux)) - 1;
    const y1 = Math.ceil(Math.max(my + lo * uy + wlo * ux, my + hi * uy + wlo * ux, my + lo * uy + whi * ux, my + hi * uy + whi * ux)) + 1;
    let n = 0;
    let k = 0;
    for (let y = Math.max(1, y0); y <= Math.min(h - 2, y1); y++) {
      for (let x = Math.max(1, x0); x <= Math.min(w - 2, x1); x++) {
        const dx = x - mx;
        const dy = y - my;
        const t = dx * ux + dy * uy;
        const o = -dx * uy + dy * ux;
        if (t < lo - 0.5 || t > hi + 0.5 || o < wlo - 0.5 || o > whi + 0.5) continue;
        n++;
        const i = y * w + x;
        if (mag[i] > THR && adiff(ang[i], rth) <= TAU) k++;
      }
    }
    return logNT + _upLogBinTail(n, k, p);
  };
  if (reg.length / ((hi - lo + 1) * (ohi - olo + 1)) < 0.7) return Infinity;
  let best = nfa(olo, ohi);
  let wl = olo;
  let wh = ohi;
  for (let s = 0; s < 5 && wh - wl > 1; s++) {
    wl += 0.25;
    wh -= 0.25;
    const v = nfa(wl, wh);
    if (v < best) best = v;
  }
  return best;
}

export function upLineSegments(gray: Float32Array, w: number, h: number): UprightSegment[] {
  const n = w * h;
  const mag = new Float32Array(n);
  const ang = new Float32Array(n);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const gx = gray[i - w + 1] + 2 * gray[i + 1] + gray[i + w + 1] - (gray[i - w - 1] + 2 * gray[i - 1] + gray[i + w - 1]);
      const gy = gray[i + w - 1] + 2 * gray[i + w] + gray[i + w + 1] - (gray[i - w - 1] + 2 * gray[i - w] + gray[i - w + 1]);
      mag[i] = Math.hypot(gx, gy);
      ang[i] = Math.atan2(gx, -gy);
    }
  }
  const THR = 0.12;
  const TAU = Math.PI / 8;
  const minPts = Math.max(12, Math.round(Math.max(w, h) * 0.03));
  const order: number[] = [];
  for (let i = 0; i < n; i++) if (mag[i] > THR) order.push(i);
  order.sort((a, b) => mag[b] - mag[a]);
  const used = new Uint8Array(n);
  const segs: UprightSegment[] = [];
  const reg: number[] = [];
  const adiff = (a: number, b: number) => {
    const d = Math.abs(a - b) % (2 * Math.PI);
    return d > Math.PI ? 2 * Math.PI - d : d;
  };
  for (const s of order) {
    if (used[s]) continue;
    reg.length = 0;
    reg.push(s);
    used[s] = 1;
    let sx = Math.cos(ang[s]);
    let sy = Math.sin(ang[s]);
    let th = ang[s];
    for (let k = 0; k < reg.length; k++) {
      const p = reg[k];
      const px = p % w;
      const py = (p / w) | 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const qx = px + dx;
          const qy = py + dy;
          if (qx < 1 || qy < 1 || qx >= w - 1 || qy >= h - 1) continue;
          const q = qy * w + qx;
          if (used[q] || mag[q] <= THR || adiff(ang[q], th) > TAU) continue;
          used[q] = 1;
          reg.push(q);
          sx += Math.cos(ang[q]);
          sy += Math.sin(ang[q]);
          th = Math.atan2(sy, sx);
        }
      }
    }
    if (reg.length < minPts) continue;
    let W = 0;
    let mx = 0;
    let my = 0;
    for (const p of reg) {
      const m = mag[p];
      W += m;
      mx += m * (p % w);
      my += m * ((p / w) | 0);
    }
    mx /= W;
    my /= W;
    let cxx = 0;
    let cyy = 0;
    let cxy = 0;
    for (const p of reg) {
      const m = mag[p];
      const dx = (p % w) - mx;
      const dy = ((p / w) | 0) - my;
      cxx += m * dx * dx;
      cyy += m * dy * dy;
      cxy += m * dx * dy;
    }
    const a = 0.5 * Math.atan2(2 * cxy, cxx - cyy);
    const ux = Math.cos(a);
    const uy = Math.sin(a);
    let lo = Infinity;
    let hi = -Infinity;
    let wd = 0;
    for (const p of reg) {
      const dx = (p % w) - mx;
      const dy = ((p / w) | 0) - my;
      const t = dx * ux + dy * uy;
      const o = -dx * uy + dy * ux;
      if (t < lo) lo = t;
      if (t > hi) hi = t;
      wd += o * o;
    }
    const len = hi - lo;
    const thick = Math.sqrt(wd / reg.length);
    if (len < minPts || thick > Math.max(1.5, len * 0.06)) continue;
    let rth = a;
    if (adiff(rth, th) > Math.PI / 2) rth += Math.PI;
    if (_upRectLogNFA(mag, ang, w, h, mx, my, ux, uy, rth, lo, hi, reg, THR, TAU, thick) >= 0) continue;
    segs.push({ x1: mx + lo * ux, y1: my + lo * uy, x2: mx + hi * ux, y2: my + hi * uy, len });
  }
  return segs;
}

export function _upAxisDev(s: Pick<UprightSegment, 'x1' | 'y1' | 'x2' | 'y2'>): { axis: 'h' | 'v'; dev: number } {
  let a = (Math.atan2(s.y2 - s.y1, s.x2 - s.x1) * 180) / Math.PI;
  a = ((a % 180) + 180) % 180;
  if (a <= 45) return { axis: 'h', dev: a };
  if (a >= 135) return { axis: 'h', dev: a - 180 };
  return { axis: 'v', dev: a - 90 };
}

export function _upWMedian(v: [number, number][]): number | null {
  if (!v.length) return null;
  const sorted = v.slice().sort((a, b) => a[0] - b[0]);
  let tot = 0;
  for (const x of sorted) tot += x[1];
  let acc = 0;
  for (const x of sorted) {
    acc += x[1];
    if (acc >= tot / 2) return x[0];
  }
  return sorted[sorted.length - 1][0];
}

export function upLevelAngle(segs: UprightSegment[], w: number, h: number, maxTilt?: number): number | null {
  const cap = maxTilt || 15;
  let c = segs.map((s) => ({ ..._upAxisDev(s), len: s.len })).filter((d) => Math.abs(d.dev) <= cap);
  let est: number | null = null;
  for (let it = 0; it < 4; it++) {
    est = _upWMedian(c.map((d) => [d.dev, d.len]));
    if (est === null) return null;
    const tol = it < 2 ? 4 : 1.5;
    const keep = c.filter((d) => Math.abs(d.dev - est!) <= tol);
    if (keep.length === c.length) break;
    c = keep;
  }
  let tot = 0;
  for (const d of c) tot += d.len;
  if (c.length < 2 || tot < 0.35 * Math.max(w, h)) return null;
  let sw = 0;
  let sm = 0;
  for (const d of c) {
    sw += d.len;
    sm += d.len * d.dev;
  }
  const corr = -sm / sw;
  return Math.abs(corr) < 0.05 ? 0 : Math.round(corr * 20) / 20;
}

export function _upH(pv: number, ph: number, rot: number): number[] {
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  return [c, -s, 0, s, c, 0, ph * c + pv * s, -ph * s + pv * c, 1];
}

export function _upSrcLine(s: Pick<UprightSegment, 'x1' | 'y1' | 'x2' | 'y2'>, w: number, h: number): [number, number, number] {
  const p1 = [s.x1 / w - 0.5, 0.5 - s.y1 / h, 1];
  const p2 = [s.x2 / w - 0.5, 0.5 - s.y2 / h, 1];
  return [p1[1] * p2[2] - p1[2] * p2[1], p1[2] * p2[0] - p1[0] * p2[2], p1[0] * p2[1] - p1[1] * p2[0]];
}

export function _upVertResid(l: [number, number, number], H: number[], w: number, h: number): number {
  const a = H[0] * l[0] + H[3] * l[1] + H[6] * l[2];
  const b = H[1] * l[0] + H[4] * l[1] + H[7] * l[2];
  const ax = a / w;
  const by = b / h;
  const n = Math.hypot(ax, by);
  return n > 0 ? by / n : 1;
}

export function upFitVertical(
  segs: UprightSegment[],
  w: number,
  h: number,
  ph = 0,
): { pv: number; rot: number; lines: number } | null {
  const phVal = ph || 0;
  let c = segs
    .filter((s) => {
      const d = _upAxisDev(s);
      return d.axis === 'v' && Math.abs(d.dev) <= 30;
    })
    .map((s) => ({ l: _upSrcLine(s, w, h), len: s.len }));
  let tot = 0;
  for (const d of c) tot += d.len;
  if (c.length < 2 || tot < 0.3 * h) return null;
  const PVM = 0.4;
  const RM = Math.PI / 18;
  const cost = (lines: typeof c, pv: number, rot: number) => {
    const H = _upH(pv, phVal, rot);
    let e = 0;
    for (const d of lines) {
      const r = _upVertResid(d.l, H, w, h);
      e += d.len * r * r;
    }
    return e + 1e-4 * tot * pv * pv;
  };
  const fit = (lines: typeof c) => {
    let best = { pv: 0, rot: 0, e: cost(lines, 0, 0) };
    let spv = PVM / 10;
    let sr = RM / 10;
    for (let pv = -PVM; pv <= PVM + 1e-9; pv += spv) {
      for (let r = -RM; r <= RM + 1e-9; r += sr) {
        const e = cost(lines, pv, r);
        if (e < best.e) best = { pv, rot: r, e };
      }
    }
    for (let k = 0; k < 6; k++) {
      spv /= 4;
      sr /= 4;
      const b0 = best;
      for (let i = -4; i <= 4; i++) {
        for (let j = -4; j <= 4; j++) {
          const pv = Math.max(-PVM, Math.min(PVM, b0.pv + i * spv));
          const r = Math.max(-RM, Math.min(RM, b0.rot + j * sr));
          const e = cost(lines, pv, r);
          if (e < best.e) best = { pv, rot: r, e };
        }
      }
    }
    return best;
  };
  let best = fit(c);
  for (let it = 0; it < 3; it++) {
    const H = _upH(best.pv, phVal, best.rot);
    const tol = Math.sin(((it ? 1.5 : 4) * Math.PI) / 180);
    const keep = c.filter((d) => Math.abs(_upVertResid(d.l, H, w, h)) <= tol);
    let kt = 0;
    for (const d of keep) kt += d.len;
    if (keep.length < 2 || kt < 0.2 * h || keep.length === c.length) break;
    c = keep;
    best = fit(c);
  }
  return { pv: best.pv, rot: best.rot, lines: c.length };
}

export function upAmount(v: number, pct?: number | null): number {
  return Math.round(v * (pct == null ? 85 : pct)) / 100;
}
