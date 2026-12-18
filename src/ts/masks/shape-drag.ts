export interface MaskShapeState {
  cx?: number;
  cy?: number;
  rx?: number;
  ry?: number;
  rot?: number;
  feather?: number | null;
  x0?: number;
  y0?: number;
  x1?: number;
  y1?: number;
}

export interface MaskDragContext {
  m0: MaskShapeState;
  which: string;
  px: number;
  py: number;
}

export function _mskShapeDrag(
  type: 'radial' | 'linear' | string,
  d: MaskDragContext,
  px: number,
  py: number,
  W: number,
  H: number,
  shift: boolean,
  bx = 1,
): Partial<MaskShapeState> {
  const o = d.m0;
  const k = d.which;
  const ddx = px - d.px;
  const ddy = py - d.py;
  const cl = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
  if (type === 'radial') {
    if (k === 'draw') {
      let rx = Math.abs(px - d.px);
      let ry = Math.abs(py - d.py);
      if (shift) {
        const r = Math.max(rx * W, ry * H);
        rx = r / W;
        ry = r / H;
      }
      return { cx: d.px, cy: d.py, rx: Math.max(0.01, rx), ry: Math.max(0.01, ry), rot: 0 };
    }
    if (k === 'move' || k === 'c') return { cx: cl((o.cx ?? 0) + ddx, 0, bx), cy: cl((o.cy ?? 0) + ddy, 0, 1) };
    if (k === 'rot') {
      const a0 = Math.atan2((d.py - (o.cy ?? 0)) * H, (d.px - (o.cx ?? 0)) * W);
      const a1 = Math.atan2((py - (o.cy ?? 0)) * H, (px - (o.cx ?? 0)) * W);
      return { rot: (o.rot ?? 0) + (a1 - a0) };
    }
    const rot = o.rot ?? 0;
    const cx = o.cx ?? 0;
    const cy = o.cy ?? 0;
    const cr = Math.cos(rot);
    const sr = Math.sin(rot);
    const qx = px - cx;
    const qy = py - cy;
    const lx = Math.abs(qx * cr + qy * sr);
    const ly = Math.abs(-qx * sr + qy * cr);
    if (k === 'f') {
      const tn = (x: number, y: number) => {
        const a = x - cx;
        const b = y - cy;
        return Math.hypot((a * cr + b * sr) / Math.max(o.rx ?? 0, 1e-4), (-a * sr + b * cr) / Math.max(o.ry ?? 0, 1e-4));
      };
      const ft0 = Math.max(1 - 2 * (o.feather != null ? o.feather : 0.5), 0);
      const ft = cl(ft0 + tn(px, py) - tn(d.px, d.py), 0, 1);
      return { feather: cl((1 - ft) / 2, 0, 0.5) };
    }
    if (k === 'rx') {
      const rx = Math.max(0.01, lx);
      return shift ? { rx, ry: Math.max(0.01, ((o.ry ?? 0) * rx) / Math.max(o.rx ?? 0, 1e-4)) } : { rx };
    }
    if (k === 'ry') {
      const ry = Math.max(0.01, ly);
      return shift ? { ry, rx: Math.max(0.01, ((o.rx ?? 0) * ry) / Math.max(o.ry ?? 0, 1e-4)) } : { ry };
    }
    return {};
  }
  if (k === 'draw') {
    if (shift) {
      if (Math.abs((px - d.px) * W) > Math.abs((py - d.py) * H)) py = d.py;
      else px = d.px;
    }
    return { x0: d.px, y0: d.py, x1: px, y1: py };
  }
  const ox0 = o.x0 ?? 0;
  const oy0 = o.y0 ?? 0;
  const ox1 = o.x1 ?? 0;
  const oy1 = o.y1 ?? 0;
  if (k === 'lmove') {
    const mx = (ox0 + ox1) / 2;
    const my = (oy0 + oy1) / 2;
    const tx = cl(mx + ddx, 0, bx) - mx;
    const ty = cl(my + ddy, 0, 1) - my;
    return { x0: ox0 + tx, y0: oy0 + ty, x1: ox1 + tx, y1: oy1 + ty };
  }
  if (k === 'lrot') {
    const mx = (ox0 + ox1) / 2;
    const my = (oy0 + oy1) / 2;
    const a = Math.atan2((py - my) * H, (px - mx) * W) - Math.atan2((d.py - my) * H, (d.px - mx) * W);
    const c = Math.cos(a);
    const s = Math.sin(a);
    const hx = ((ox1 - ox0) / 2) * W;
    const hy = ((oy1 - oy0) / 2) * H;
    const rx = (hx * c - hy * s) / W;
    const ry = (hx * s + hy * c) / H;
    return { x0: mx - rx, y0: my - ry, x1: mx + rx, y1: my + ry };
  }
  if (k === 'p0' || k === 'p1') {
    const ax = ox1 - ox0;
    const ay = oy1 - oy0;
    const L = Math.hypot(ax, ay) || 1e-4;
    const ux = ax / L;
    const uy = ay / L;
    if (k === 'p1') {
      const t = Math.max(0.005, (px - ox0) * ux + (py - oy0) * uy);
      return { x1: ox0 + ux * t, y1: oy0 + uy * t };
    }
    const t = Math.max(0.005, (ox1 - px) * ux + (oy1 - py) * uy);
    return { x0: ox1 - ux * t, y0: oy1 - uy * t };
  }
  return {};
}

export function _mskShapeDragAR(
  type: 'radial' | 'linear' | string,
  d: MaskDragContext,
  px: number,
  py: number,
  W: number,
  H: number,
  shift: boolean,
  a?: number,
): Partial<MaskShapeState> {
  if (!(a && a > 0)) return _mskShapeDrag(type, d, px, py, W, H, shift);
  const X = ['cx', 'rx', 'x0', 'x1'] as const;
  const o2: MaskShapeState = { ...d.m0 };
  for (const k of X) {
    if (o2[k] != null) o2[k] = o2[k]! * a;
  }
  const r = _mskShapeDrag(type, { ...d, m0: o2, px: d.px * a }, px * a, py, H, H, shift, a);
  for (const k of X) {
    if (r[k] != null) r[k] = r[k]! / a;
  }
  return r;
}

