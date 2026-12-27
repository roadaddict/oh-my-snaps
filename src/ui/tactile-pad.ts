import { clamp } from '../engine/edit-math.ts';

export type TactilePadTheme = 'film' | 'fix' | 'effects' | 'colour';

export interface TactilePadAxis {
  min: number;
  max: number;
  step: number;
  defaultValue: number;
  value: number;
  displayScale: number;
  negLabel: string;
  posLabel: string;
}

export interface TactilePadConfig {
  title?: string;
  theme: TactilePadTheme;
  /** Base hue (0..360) used by the 'colour' theme dot matrix field. */
  hueDeg?: number;
  xAxis: TactilePadAxis;
  yAxis: TactilePadAxis;
  onInput: (xVal: number, yVal: number, dominant: 'x' | 'y') => void;
  onCommit?: (xVal: number, yVal: number) => void;
}

export interface TactilePadHandle {
  el: HTMLElement;
  setValues: (xVal: number, yVal: number) => void;
  setTitle: (title: string) => void;
  setHue: (hueDeg: number) => void;
  redraw: () => void;
  dispose: () => void;
}

const COLS = 15;
const ROWS = 6;
const PAD_X = 16;
const PAD_Y = 14;

function snap(raw: number, axis: TactilePadAxis): number {
  const s = Math.max(1e-5, axis.step);
  const clamped = clamp(raw, axis.min, axis.max);
  const snapped = Math.round((clamped - axis.min) / s) * s + axis.min;
  return clamp(Number(snapped.toFixed(4)), axis.min, axis.max);
}

function setScrubbing(on: boolean): void {
  if (on) document.documentElement.dataset.scrubbing = 'true';
  else delete document.documentElement.dataset.scrubbing;
}

function fmtAbs(val: number, scale: number): string {
  const n = Math.abs(val / scale);
  return n.toFixed(1);
}

function sampleFieldHsl(
  theme: TactilePadTheme,
  u: number,
  v: number,
  glow: number,
  hueDeg: number,
): [number, number, number] {
  if (theme === 'film') {
    const h = 30;
    const s = 18 + u * 44 + glow * 12;
    const l = 15 + u * 30 + v * 19 + glow * 26;
    return [h, clamp(s, 0, 82), clamp(l, 12, 84)];
  }
  if (theme === 'fix') {
    const t = clamp(u, 0, 1);
    let h: number;
    let s: number;
    if (t < 0.5) {
      const k = 1 - t * 2;
      h = 212;
      s = k * 34 + glow * 8;
    } else {
      const k = (t - 0.5) * 2;
      h = 34;
      s = k * 48 + glow * 10;
    }
    const l = 16 + v * 46 + glow * 22;
    return [h, clamp(s, 0, 76), clamp(l, 12, 84)];
  }
  if (theme === 'effects') {
    const h = 14 + u * 22;
    const s = 12 + v * 54 + glow * 10;
    const l = 15 + v * 34 + u * 18 + glow * 24;
    return [h, clamp(s, 0, 82), clamp(l, 12, 84)];
  }
  // 'colour'
  const s = 12 + u * 72;
  const l = 20 + v * 48 + glow * 16;
  return [((hueDeg % 360) + 360) % 360, clamp(s, 10, 92), clamp(l, 14, 82)];
}

/**
 * Interactive 2D Dot-Matrix Tactile Pad matching C Film, C Fix: a spot, and C Colour mockups.
 * Drag horizontally/vertically across the luminous dot field; double-tap to reset both axes.
 */
export function createTactilePad(initial: TactilePadConfig): TactilePadHandle {
  let title = initial.title ?? '';
  let hueDeg = initial.hueDeg ?? 325;
  const xAxis: TactilePadAxis = { ...initial.xAxis };
  const yAxis: TactilePadAxis = { ...initial.yAxis };

  let xVal = snap(xAxis.value, xAxis);
  let yVal = snap(yAxis.value, yAxis);

  const el = document.createElement('div');
  el.className = 'oms-pad';
  el.setAttribute('role', 'group');
  el.setAttribute('aria-label', title ? `${title} 2D pad` : '2D adjustment pad');
  el.tabIndex = 0;

  const cv = document.createElement('canvas');
  cv.className = 'oms-pad-canvas';
  el.appendChild(cv);

  const titleEl = document.createElement('span');
  titleEl.className = 'oms-pad-title';
  titleEl.textContent = title;
  titleEl.hidden = !title;

  const lblTop = document.createElement('span');
  lblTop.className = 'oms-pad-lbl is-top tabular-nums';
  const lblBot = document.createElement('span');
  lblBot.className = 'oms-pad-lbl is-bottom tabular-nums';
  const lblLeft = document.createElement('span');
  lblLeft.className = 'oms-pad-lbl is-left tabular-nums';
  const lblRight = document.createElement('span');
  lblRight.className = 'oms-pad-lbl is-right tabular-nums';

  const puck = document.createElement('span');
  puck.className = 'oms-pad-puck';
  puck.setAttribute('aria-hidden', 'true');

  el.append(titleEl, lblTop, lblBot, lblLeft, lblRight, puck);

  let cssW = 320;
  let cssH = 124;

  const measure = () => {
    const r = el.getBoundingClientRect();
    if (r.width > 16) cssW = Math.round(r.width);
    if (r.height > 16) cssH = Math.round(r.height);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pw = Math.max(1, Math.round(cssW * dpr));
    const ph = Math.max(1, Math.round(cssH * dpr));
    if (cv.width !== pw || cv.height !== ph) {
      cv.width = pw;
      cv.height = ph;
    }
    return dpr;
  };

  const toNorm = (val: number, axis: TactilePadAxis) =>
    clamp((val - axis.min) / Math.max(1e-5, axis.max - axis.min), 0, 1);

  const syncAxisLabels = (
    val: number,
    axis: TactilePadAxis,
    negEl: HTMLElement,
    posEl: HTMLElement,
  ) => {
    const isBipolar = axis.min < 0 && axis.max > 0;
    const thr = Math.max(axis.step * 0.49, axis.displayScale * 0.05);
    if (isBipolar) {
      if (val > thr) {
        posEl.textContent = `${axis.posLabel} ${fmtAbs(val, axis.displayScale)}`;
        posEl.classList.add('is-lit');
        negEl.textContent = axis.negLabel;
        negEl.classList.remove('is-lit');
      } else if (val < -thr) {
        negEl.textContent = `${axis.negLabel} ${fmtAbs(val, axis.displayScale)}`;
        negEl.classList.add('is-lit');
        posEl.textContent = axis.posLabel;
        posEl.classList.remove('is-lit');
      } else {
        posEl.textContent = axis.posLabel;
        negEl.textContent = axis.negLabel;
        posEl.classList.remove('is-lit');
        negEl.classList.remove('is-lit');
      }
    } else {
      if (val > axis.min + thr) {
        posEl.textContent = `${axis.posLabel} ${fmtAbs(val, axis.displayScale)}`;
        posEl.classList.add('is-lit');
      } else {
        posEl.textContent = axis.posLabel;
        posEl.classList.remove('is-lit');
      }
      negEl.textContent = axis.negLabel;
      negEl.classList.remove('is-lit');
    }
  };

  const redraw = () => {
    const dpr = measure();
    const ctx = cv.getContext('2d');
    const pu = toNorm(xVal, xAxis);
    const pv = toNorm(yVal, yAxis);

    const innerW = Math.max(1, cssW - PAD_X * 2);
    const innerH = Math.max(1, cssH - PAD_Y * 2);

    if (ctx) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cssW, cssH);

      for (let row = 0; row < ROWS; row++) {
        const v = 1 - row / (ROWS - 1); // 1 top -> 0 bottom
        const py = PAD_Y + (1 - v) * innerH;
        for (let col = 0; col < COLS; col++) {
          const u = col / (COLS - 1);
          const px = PAD_X + u * innerW;
          const dist = Math.hypot((u - pu) * 1.4, v - pv);
          const glow = Math.exp(-dist * dist * 10);
          const radius = 2.55 + glow * 1.35;
          const [h, s, l] = sampleFieldHsl(initial.theme, u, v, glow, hueDeg);
          ctx.beginPath();
          ctx.arc(px, py, radius, 0, Math.PI * 2);
          ctx.fillStyle = `hsl(${h.toFixed(0)} ${s.toFixed(0)}% ${l.toFixed(0)}%)`;
          ctx.fill();
        }
      }
    }

    const puckX = PAD_X + pu * innerW;
    const puckY = PAD_Y + (1 - pv) * innerH;
    const [ph, ps, pl] = sampleFieldHsl(initial.theme, pu, pv, 0.85, hueDeg);
    puck.style.left = `${puckX.toFixed(1)}px`;
    puck.style.top = `${puckY.toFixed(1)}px`;
    puck.style.background = `hsla(${ph.toFixed(0)}, ${ps.toFixed(0)}%, ${Math.max(24, pl - 8).toFixed(0)}%, 0.62)`;

    syncAxisLabels(xVal, xAxis, lblLeft, lblRight);
    syncAxisLabels(yVal, yAxis, lblBot, lblTop);
  };

  let dragging = false;
  let dirty = false;
  let lastTapTs = 0;
  let lastXVal = xVal;
  let lastYVal = yVal;

  const applyClient = (clientX: number, clientY: number) => {
    const r = el.getBoundingClientRect();
    const innerW = Math.max(1, r.width - PAD_X * 2);
    const innerH = Math.max(1, r.height - PAD_Y * 2);
    const u = clamp((clientX - r.left - PAD_X) / innerW, 0, 1);
    const v = clamp(1 - (clientY - r.top - PAD_Y) / innerH, 0, 1);

    const nextX = snap(xAxis.min + u * (xAxis.max - xAxis.min), xAxis);
    const nextY = snap(yAxis.min + v * (yAxis.max - yAxis.min), yAxis);
    const dxNorm = Math.abs(nextX - lastXVal) / Math.max(1e-5, xAxis.max - xAxis.min);
    const dyNorm = Math.abs(nextY - lastYVal) / Math.max(1e-5, yAxis.max - yAxis.min);

    if (Math.abs(nextX - xVal) < 1e-5 && Math.abs(nextY - yVal) < 1e-5) return;

    // Zero-detent haptic on bipolar axes
    if (xAxis.min < 0 && xAxis.max > 0 && Math.sign(xVal - xAxis.defaultValue) !== 0 && nextX === xAxis.defaultValue) {
      try { navigator.vibrate?.(4); } catch { /* ignore */ }
    }
    if (yAxis.min < 0 && yAxis.max > 0 && Math.sign(yVal - yAxis.defaultValue) !== 0 && nextY === yAxis.defaultValue) {
      try { navigator.vibrate?.(4); } catch { /* ignore */ }
    }

    xVal = nextX;
    yVal = nextY;
    const dominant: 'x' | 'y' = dxNorm >= dyNorm ? 'x' : 'y';
    lastXVal = xVal;
    lastYVal = yVal;
    dirty = true;
    redraw();
    initial.onInput(xVal, yVal, dominant);
  };

  const resetBoth = () => {
    const nx = snap(xAxis.defaultValue, xAxis);
    const ny = snap(yAxis.defaultValue, yAxis);
    if (Math.abs(nx - xVal) < 1e-5 && Math.abs(ny - yVal) < 1e-5) return;
    xVal = nx;
    yVal = ny;
    lastXVal = xVal;
    lastYVal = yVal;
    redraw();
    initial.onInput(xVal, yVal, 'y');
    initial.onCommit?.(xVal, yVal);
  };

  el.addEventListener('pointerdown', (e) => {
    const now = Date.now();
    if (e.pointerType === 'touch' && now - lastTapTs < 280) {
      lastTapTs = 0;
      resetBoth();
      e.preventDefault();
      return;
    }
    lastTapTs = now;
    dragging = true;
    dirty = false;
    el.classList.add('is-dragging');
    setScrubbing(true);
    el.setPointerCapture(e.pointerId);
    applyClient(e.clientX, e.clientY);
    e.preventDefault();
  });

  el.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    applyClient(e.clientX, e.clientY);
  });

  const endDrag = () => {
    if (!dragging) return;
    dragging = false;
    el.classList.remove('is-dragging');
    setScrubbing(false);
    if (dirty) {
      dirty = false;
      initial.onCommit?.(xVal, yVal);
    }
  };
  el.addEventListener('pointerup', endDrag);
  el.addEventListener('pointercancel', endDrag);

  el.addEventListener('dblclick', (e) => {
    e.preventDefault();
    resetBoth();
  });

  el.addEventListener('keydown', (e) => {
    const mult = e.shiftKey ? 5 : 1;
    let nx = xVal;
    let ny = yVal;
    let dom: 'x' | 'y' = 'x';
    if (e.key === 'ArrowRight') nx = xVal + xAxis.step * mult;
    else if (e.key === 'ArrowLeft') nx = xVal - xAxis.step * mult;
    else if (e.key === 'ArrowUp') { ny = yVal + yAxis.step * mult; dom = 'y'; }
    else if (e.key === 'ArrowDown') { ny = yVal - yAxis.step * mult; dom = 'y'; }
    else if (e.key === 'Backspace' || e.key === 'Delete') { resetBoth(); e.preventDefault(); return; }
    else return;
    e.preventDefault();
    const sx = snap(nx, xAxis);
    const sy = snap(ny, yAxis);
    if (Math.abs(sx - xVal) < 1e-5 && Math.abs(sy - yVal) < 1e-5) return;
    xVal = sx;
    yVal = sy;
    lastXVal = xVal;
    lastYVal = yVal;
    redraw();
    initial.onInput(xVal, yVal, dom);
    initial.onCommit?.(xVal, yVal);
  });

  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => redraw()) : null;
  ro?.observe(el);

  requestAnimationFrame(() => redraw());
  redraw();

  return {
    el,
    setValues(nx: number, ny: number) {
      if (dragging) return;
      xVal = snap(nx, xAxis);
      yVal = snap(ny, yAxis);
      lastXVal = xVal;
      lastYVal = yVal;
      redraw();
    },
    setTitle(next: string) {
      title = next;
      titleEl.textContent = next;
      titleEl.hidden = !next;
      el.setAttribute('aria-label', next ? `${next} 2D pad` : '2D adjustment pad');
    },
    setHue(nextHue: number) {
      hueDeg = nextHue;
      redraw();
    },
    redraw,
    dispose() {
      ro?.disconnect();
    },
  };
}
