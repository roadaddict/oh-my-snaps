import { clamp } from '../engine/edit-math.ts';
import { hapticDetent, hapticTick } from './haptics.ts';
import { ICONS } from './icons.ts';

export type TactilePadTheme = 'film' | 'fix' | 'effects' | 'colour' | 'tone';

export const DESKTOP_PAD_MIN_WIDTH = 1024;
export const DESKTOP_PAD_MIN_HEIGHT = 920;
export const DESKTOP_PAD_MEDIA_QUERY = `(min-width: ${DESKTOP_PAD_MIN_WIDTH}px) and (min-height: ${DESKTOP_PAD_MIN_HEIGHT}px)`;

export function shouldDockDesktopPad(width: number, height: number): boolean {
  return width >= DESKTOP_PAD_MIN_WIDTH && height >= DESKTOP_PAD_MIN_HEIGHT;
}

export function syncPadToggleBtn(
  btn: HTMLButtonElement,
  opts: { isPad: boolean; dockMode: boolean; dialsIcon?: 'drums' | 'dials' },
): void {
  const { isPad, dockMode, dialsIcon = 'drums' } = opts;
  btn.innerHTML = dockMode
    ? ICONS.padDots
    : (isPad ? (dialsIcon === 'dials' ? ICONS.dialsToggle : ICONS.drumsToggle) : ICONS.padDots);
  btn.setAttribute(
    'aria-label',
    dockMode
      ? (isPad ? 'Hide Magic Pad' : 'Show Magic Pad')
      : (isPad ? 'Switch to Dials mode' : 'Switch to Pad mode'),
  );
  btn.classList.toggle('is-on', isPad);
}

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
  /** Optional photo source sampled into a 19×7 color grid mirroring the active frame. */
  getSampleSource?: () => HTMLCanvasElement | ImageBitmap | null;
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

const COLS = 19;
const ROWS = 7;
const PAD_X = 12;
const PAD_Y = 12;
const LOUPE_R = 21;
const LOUPE_ZOOM = 1.18;
const LOUPE_DOT_SCALE = 1.48;

let sampleCv: HTMLCanvasElement | null = null;
let cachedSrc: HTMLCanvasElement | ImageBitmap | null = null;
let cachedSrcW = 0;
let cachedSrcH = 0;
let cachedGrid: Uint8ClampedArray | null = null;

function sampleGridRgb(src: HTMLCanvasElement | ImageBitmap | null): Uint8ClampedArray | null {
  if (!src || !src.width || !src.height) return null;
  if (src === cachedSrc && src.width === cachedSrcW && src.height === cachedSrcH && cachedGrid) {
    return cachedGrid;
  }
  if (!sampleCv) {
    sampleCv = document.createElement('canvas');
    sampleCv.width = COLS;
    sampleCv.height = ROWS;
  }
  const ctx = sampleCv.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.clearRect(0, 0, COLS, ROWS);
  ctx.drawImage(src, 0, 0, COLS, ROWS);
  try {
    cachedGrid = ctx.getImageData(0, 0, COLS, ROWS).data;
    cachedSrc = src;
    cachedSrcW = src.width;
    cachedSrcH = src.height;
    return cachedGrid;
  } catch {
    return null;
  }
}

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
  return String(Math.round(Math.abs(val / scale)));
}

function hslToRgb(hDeg: number, sPct: number, lPct: number): [number, number, number] {
  const h = (((hDeg % 360) + 360) % 360) / 360;
  const s = clamp(sPct / 100, 0, 1);
  const l = clamp(lPct / 100, 0, 1);
  if (s === 0) {
    const v = Math.round(l * 255);
    return [v, v, v];
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const hue = (t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  return [
    Math.round(hue(h + 1 / 3) * 255),
    Math.round(hue(h) * 255),
    Math.round(hue(h - 1 / 3) * 255),
  ];
}

function computeDotRgb(
  theme: TactilePadTheme,
  col: number,
  row: number,
  u: number,
  v: number,
  glow: number,
  hueDeg: number,
  photoRgb: Uint8ClampedArray | null,
  brightBoost = 0,
): [number, number, number] {
  const pIdx = (row * COLS + col) * 4;
  if (theme === 'film' || theme === 'effects') {
    if (photoRgb) {
      let r = photoRgb[pIdx];
      let g = photoRgb[pIdx + 1];
      let b = photoRgb[pIdx + 2];
      // Gentle saturation boost so photo colors read cleanly as muted darkroom dots.
      const lum = r * 0.299 + g * 0.587 + b * 0.114;
      r = clamp(lum + (r - lum) * 1.18, 0, 255);
      g = clamp(lum + (g - lum) * 1.18, 0, 255);
      b = clamp(lum + (b - lum) * 1.18, 0, 255);
      // Warm amber / cool blue slight cinematic floor so low-sat regions stay rich.
      const mul = clamp(0.36 + u * 0.34 + v * 0.30 + glow * 0.16 + brightBoost, 0.22, 1.28);
      return [
        Math.round(clamp(r * mul + 10 * glow, 16, 255)),
        Math.round(clamp(g * mul + 8 * glow, 16, 255)),
        Math.round(clamp(b * mul + 8 * glow, 18, 255)),
      ];
    }
    const h = u < 0.5 ? 28 + (0.5 - u) * 10 : 210 + (u - 0.5) * 14;
    const s = 26 + Math.abs(u - 0.5) * 58 + glow * 14;
    const l = 18 + v * 30 + glow * 26 + brightBoost * 24;
    return hslToRgb(h, s, l);
  }
  if (theme === 'tone') {
    const t = clamp(u, 0, 1);
    const l = 14 + v * 50 + (t - 0.5) * 14 + glow * 20 + brightBoost * 18;
    const base = hslToRgb(220, 6 + t * 8, l);
    if (photoRgb) {
      const m = 0.18;
      return [
        Math.round(clamp(base[0] * (1 - m) + photoRgb[pIdx] * m, 14, 255)),
        Math.round(clamp(base[1] * (1 - m) + photoRgb[pIdx + 1] * m, 14, 255)),
        Math.round(clamp(base[2] * (1 - m) + photoRgb[pIdx + 2] * m, 16, 255)),
      ];
    }
    return base;
  }
  if (theme === 'fix') {
    const t = clamp(u, 0, 1);
    const h = t < 0.5 ? 212 : 34;
    const s = (t < 0.5 ? (1 - t * 2) * 38 : (t - 0.5) * 2 * 52) + glow * 10;
    const l = 16 + v * 46 + glow * 22 + brightBoost * 20;
    const base = hslToRgb(h, s, l);
    if (photoRgb) {
      const m = 0.18;
      return [
        Math.round(clamp(base[0] * (1 - m) + photoRgb[pIdx] * m, 14, 255)),
        Math.round(clamp(base[1] * (1 - m) + photoRgb[pIdx + 1] * m, 14, 255)),
        Math.round(clamp(base[2] * (1 - m) + photoRgb[pIdx + 2] * m, 16, 255)),
      ];
    }
    return base;
  }
  // 'colour'
  const s = 12 + u * 72;
  const l = 20 + v * 48 + glow * 16 + brightBoost * 20;
  return hslToRgb(hueDeg, s, l);
}

/**
 * Interactive 19×7 Photo-Sampled Dot-Matrix Tactile Pad with HiDPI canvas optical magnifying loupe puck.
 * Drag horizontally/vertically across the dot field; double-tap to reset both axes.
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

  el.append(titleEl, lblTop, lblBot, lblLeft, lblRight);

  let cssW = 320;
  let cssH = 132;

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
    const thr = Math.max(axis.step * 0.49, axis.displayScale * 0.5);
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
    const photoRgb = sampleGridRgb(initial.getSampleSource?.() ?? null);

    const innerW = Math.max(1, cssW - PAD_X * 2);
    const innerH = Math.max(1, cssH - PAD_Y * 2);
    const puckX = clamp(PAD_X + pu * innerW, LOUPE_R + 3, Math.max(LOUPE_R + 3, cssW - LOUPE_R - 3));
    const puckY = clamp(PAD_Y + (1 - pv) * innerH, LOUPE_R + 3, Math.max(LOUPE_R + 3, cssH - LOUPE_R - 3));

    if (ctx) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cssW, cssH);

      // Base 19×7 luminous dot matrix
      for (let row = 0; row < ROWS; row++) {
        const v = 1 - row / (ROWS - 1);
        const py = PAD_Y + (1 - v) * innerH;
        for (let col = 0; col < COLS; col++) {
          const u = col / (COLS - 1);
          const px = PAD_X + u * innerW;
          const dist = Math.hypot((u - pu) * 1.4, v - pv);
          const glow = Math.exp(-dist * dist * 10);
          const radius = 2.05 + glow * 0.85;
          const [r, g, b] = computeDotRgb(initial.theme, col, row, u, v, glow, hueDeg, photoRgb);
          ctx.beginPath();
          ctx.arc(px, py, radius, 0, Math.PI * 2);
          ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
          ctx.fill();
        }
      }

      // Soft drop shadow beneath optical loupe
      ctx.save();
      ctx.beginPath();
      ctx.arc(puckX, puckY + 2, LOUPE_R + 1, 0, Math.PI * 2);
      ctx.shadowColor = 'rgba(0, 0, 0, 0.72)';
      ctx.shadowBlur = 14;
      ctx.shadowOffsetY = 4;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.8)';
      ctx.fill();
      ctx.restore();

      // Magnifying glass loupe: clip, fill dark obsidian lens, redraw cluster of magnified nearby dots
      ctx.save();
      ctx.beginPath();
      ctx.arc(puckX, puckY, LOUPE_R, 0, Math.PI * 2);
      ctx.clip();

      ctx.fillStyle = '#0D0E12';
      ctx.fillRect(puckX - LOUPE_R - 2, puckY - LOUPE_R - 2, LOUPE_R * 2 + 4, LOUPE_R * 2 + 4);

      for (let row = 0; row < ROWS; row++) {
        const v = 1 - row / (ROWS - 1);
        const py = PAD_Y + (1 - v) * innerH;
        const my = puckY + (py - puckY) * LOUPE_ZOOM;
        if (Math.abs(my - puckY) > LOUPE_R + 10) continue;
        for (let col = 0; col < COLS; col++) {
          const u = col / (COLS - 1);
          const px = PAD_X + u * innerW;
          const mx = puckX + (px - puckX) * LOUPE_ZOOM;
          if (Math.abs(mx - puckX) > LOUPE_R + 10) continue;
          const dist = Math.hypot((u - pu) * 1.4, v - pv);
          const glow = Math.exp(-dist * dist * 10);
          const radius = (2.05 + glow * 0.85) * LOUPE_DOT_SCALE;
          const [r, g, b] = computeDotRgb(initial.theme, col, row, u, v, glow, hueDeg, photoRgb, 0.1);
          ctx.beginPath();
          ctx.arc(mx, my, radius, 0, Math.PI * 2);
          ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
          ctx.fill();
        }
      }

      // Subtle optical lens specular sheen (top-left)
      const sheen = ctx.createRadialGradient(
        puckX - LOUPE_R * 0.35,
        puckY - LOUPE_R * 0.4,
        1,
        puckX,
        puckY,
        LOUPE_R,
      );
      sheen.addColorStop(0, 'rgba(255, 255, 255, 0.16)');
      sheen.addColorStop(0.55, 'rgba(255, 255, 255, 0.02)');
      sheen.addColorStop(1, 'rgba(0, 0, 0, 0.26)');
      ctx.fillStyle = sheen;
      ctx.fillRect(puckX - LOUPE_R, puckY - LOUPE_R, LOUPE_R * 2, LOUPE_R * 2);
      ctx.restore();

      // Crisp 2.6px solid white loupe rim
      ctx.beginPath();
      ctx.arc(puckX, puckY, LOUPE_R, 0, Math.PI * 2);
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 2.6;
      ctx.stroke();
    }

    syncAxisLabels(xVal, xAxis, lblLeft, lblRight);
    syncAxisLabels(yVal, yAxis, lblBot, lblTop);

    // Avoid loupe ring covering edge axis labels
    lblTop.style.left = '';
    lblBot.style.left = '';
    lblLeft.style.top = '';
    lblRight.style.top = '';

    const padMidX = cssW * 0.5;
    const padMidY = cssH * 0.5;
    if (puckY < 16 + LOUPE_R + 14 && Math.abs(puckX - padMidX) < 64) {
      const shift = puckX <= padMidX ? puckX + LOUPE_R + 48 : puckX - LOUPE_R - 48;
      lblTop.style.left = `${clamp(shift, 52, Math.max(52, cssW - 52)).toFixed(0)}px`;
    }
    if (puckY > cssH - (16 + LOUPE_R + 14) && Math.abs(puckX - padMidX) < 64) {
      const shift = puckX <= padMidX ? puckX + LOUPE_R + 48 : puckX - LOUPE_R - 48;
      lblBot.style.left = `${clamp(shift, 52, Math.max(52, cssW - 52)).toFixed(0)}px`;
    }
    if (puckX > cssW - 112 && Math.abs(puckY - padMidY) < LOUPE_R + 14) {
      lblRight.style.top = puckY > padMidY ? '26%' : '74%';
    }
    if (puckX < 104 && Math.abs(puckY - padMidY) < LOUPE_R + 14) {
      lblLeft.style.top = puckY > padMidY ? '26%' : '74%';
    }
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

    let snappedZero = false;
    if (xAxis.min < 0 && xAxis.max > 0 && Math.sign(xVal - xAxis.defaultValue) !== 0 && nextX === xAxis.defaultValue) {
      snappedZero = true;
    }
    if (yAxis.min < 0 && yAxis.max > 0 && Math.sign(yVal - yAxis.defaultValue) !== 0 && nextY === yAxis.defaultValue) {
      snappedZero = true;
    }
    if (snappedZero) hapticDetent();
    else hapticTick();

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
    hapticDetent();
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
