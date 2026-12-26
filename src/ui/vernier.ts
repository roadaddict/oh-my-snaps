import { clamp } from '../engine/edit-math.ts';
import { ICONS } from './icons.ts';

export interface VernierOptions {
  label?: string;
  min: number;
  max: number;
  step?: number;
  defaultValue?: number;
  value: number;
  compact?: boolean;
  spectrum?: 'temp' | 'tint';
  format?: (val: number) => string;
  onInput: (val: number) => void;
  onCommit?: (val: number) => void;
}

export interface VernierHandle {
  el: HTMLElement;
  setValue: (val: number) => void;
  updateConfig: (opts: Partial<VernierOptions>) => void;
}

export function formatSigned(val: number, decimals = 0): string {
  const fixed = decimals > 0 ? val.toFixed(decimals) : String(Math.round(val));
  if (Math.abs(val) < (decimals > 0 ? 0.005 : 0.5)) {
    return decimals > 0 ? `0.${'0'.repeat(decimals)}` : '0';
  }
  return val > 0 ? `+${fixed}` : fixed;
}

function snapToStep(raw: number, min: number, max: number, step: number): number {
  const clamped = Math.max(min, Math.min(max, raw));
  const snapped = Math.round((clamped - min) / step) * step + min;
  const decimals = step < 1 ? Math.min(3, String(step).split('.')[1]?.length ?? 2) : 0;
  return Number(Math.max(min, Math.min(max, snapped)).toFixed(decimals));
}

function getAnalogScaleConfig(min: number, max: number): {
  majorStep: number;
  subDivisions: number;
  decimals: number;
} {
  const span = Math.abs(max - min);
  if (span <= 6) return { majorStep: 0.5, subDivisions: 5, decimals: 1 };
  if (span <= 60) return { majorStep: 10, subDivisions: 5, decimals: 0 };
  return { majorStep: 20, subDivisions: 4, decimals: 0 };
}

function formatScaleNumber(val: number, decimals: number): string {
  const clean = Math.abs(val) < 1e-6 ? 0 : val;
  return decimals > 0 ? clean.toFixed(decimals) : String(Math.round(clean));
}

/**
 * Slim recessed Fuji-style numbered vernier dial matching scaffolding PrecisionSlider.tsx 1:1.
 * Dynamically spaces marks around the active value, hides numbers within 26px of center so
 * ticks never collide with the readout pill, and fades surrounding chrome via data-scrubbing.
 */
export function createVernier(initial: VernierOptions): VernierHandle {
  let opts: VernierOptions = { ...initial };
  let current = clamp(opts.value, opts.min, opts.max);
  let dragging = false;
  let moved = false;
  let pointerId = -1;
  let startX = 0;
  let startVal = current;
  let lastTap = 0;

  const el = document.createElement('div');
  el.className = `oms-vernier${opts.compact ? ' is-compact' : ''}`;
  el.setAttribute('role', 'slider');
  el.tabIndex = 0;
  el.title = 'Slide vernier dial to adjust · Double-tap to reset';

  const viewport = document.createElement('div');
  viewport.className = 'oms-vernier-viewport';

  const dome = document.createElement('div');
  dome.className = 'oms-vernier-dome';
  dome.setAttribute('aria-hidden', 'true');

  const marksHost = document.createElement('div');
  marksHost.className = 'oms-vernier-marks';
  marksHost.setAttribute('aria-hidden', 'true');

  const vignette = document.createElement('div');
  vignette.className = 'oms-vernier-vignette';
  vignette.setAttribute('aria-hidden', 'true');

  const spectrumEl = document.createElement('div');
  spectrumEl.className = 'oms-vernier-spectrum';
  spectrumEl.setAttribute('aria-hidden', 'true');

  const needle = document.createElement('div');
  needle.className = 'oms-vernier-needle';
  needle.setAttribute('aria-hidden', 'true');

  const insetLabel = document.createElement('span');
  insetLabel.className = 'oms-vernier-inset-label';

  const valWrap = document.createElement('div');
  valWrap.className = 'oms-vernier-val-wrap';
  const valBadge = document.createElement('span');
  valBadge.className = 'oms-vernier-val tabular-nums';
  valWrap.appendChild(valBadge);

  const resetBtn = document.createElement('button');
  resetBtn.type = 'button';
  resetBtn.className = 'oms-vernier-reset';
  resetBtn.innerHTML = ICONS.resetSmall;
  resetBtn.hidden = true;

  viewport.append(dome, marksHost, vignette, spectrumEl, needle, insetLabel, valWrap, resetBtn);
  el.appendChild(viewport);

  const setScrubbing = (on: boolean) => {
    dragging = on;
    viewport.classList.toggle('is-dragging', on);
    if (on) document.documentElement.dataset.scrubbing = 'true';
    else delete document.documentElement.dataset.scrubbing;
  };

  const renderStaticMeta = () => {
    el.classList.toggle('is-compact', Boolean(opts.compact));
    spectrumEl.hidden = !opts.spectrum;
    spectrumEl.dataset.spec = opts.spectrum || '';
    insetLabel.textContent = opts.label || '';
    insetLabel.hidden = !opts.label;
    const lbl = opts.label || 'Adjustment';
    el.setAttribute('aria-label', lbl);
    el.setAttribute('aria-valuemin', String(opts.min));
    el.setAttribute('aria-valuemax', String(opts.max));
    el.dataset.testid = `wheel-${lbl.toLowerCase().replace(/\s+/g, '-')}`;
    resetBtn.setAttribute('aria-label', `Reset ${lbl}`);
  };

  const renderDynamic = () => {
    const { min, max, compact } = opts;
    const defVal = opts.defaultValue ?? 0;
    const step = opts.step ?? 1;
    const isModified = Math.abs(current - defVal) > 0.001;
    const isBipolar = min < 0 && max > 0;

    const scale = getAnalogScaleConfig(min, max);
    const majorPx = compact ? 50 : 70;
    const pxPerUnit = majorPx / scale.majorStep;
    const minorStep = scale.majorStep / scale.subDivisions;
    const halfViewUnits = (compact ? 115 : 225) / pxPerUnit;
    const fadeRadius = compact ? 95 : 185;

    const startIdx = Math.floor((Math.max(min, current - halfViewUnits) - min) / minorStep);
    const endIdx = Math.ceil((Math.min(max, current + halfViewUnits) - min) / minorStep);

    const frag = document.createDocumentFragment();
    for (let idx = startIdx; idx <= endIdx; idx++) {
      const val = Number((min + idx * minorStep).toFixed(4));
      if (val < min - 1e-5 || val > max + 1e-5) continue;

      const offsetPx = (val - current) * pxPerUnit;
      const distRatio = Math.min(1, Math.abs(offsetPx) / fadeRadius);
      const opacity = Math.max(0.08, 1 - Math.pow(distRatio, 1.9));
      const ratioToMajor = val / scale.majorStep;
      const isMajor = Math.abs(ratioToMajor - Math.round(ratioToMajor)) < 0.01;
      const isDefault = Math.abs(val - defVal) < minorStep * 0.15;

      const mark = document.createElement('div');
      mark.className = 'oms-vt-mark';
      mark.style.transform = `translate3d(${offsetPx.toFixed(2)}px, 0, 0)`;
      mark.style.opacity = opacity.toFixed(3);

      if (isMajor) {
        const tick = document.createElement('span');
        tick.className = `oms-vt-major${isDefault ? ' is-default' : ''}`;
        const num = document.createElement('span');
        num.className = `oms-vt-num tabular-nums${isDefault ? ' is-default' : ''}`;
        num.textContent = formatScaleNumber(val, scale.decimals);
        num.style.opacity = Math.abs(offsetPx) < 26 ? '0' : '1';
        mark.append(tick, num);
      } else {
        const tick = document.createElement('span');
        tick.className = 'oms-vt-minor';
        mark.appendChild(tick);
      }
      frag.appendChild(mark);
    }

    marksHost.innerHTML = '';
    marksHost.appendChild(frag);

    const text = opts.format
      ? opts.format(current)
      : `${current > 0 && isBipolar ? '+' : ''}${step < 1 ? current.toFixed(2) : Math.round(current)}`;
    valBadge.textContent = text;
    el.setAttribute('aria-valuenow', String(current));
    el.setAttribute('aria-valuetext', text);
    el.classList.toggle('is-modified', isModified);
    resetBtn.hidden = !isModified || dragging;
  };

  const triggerHaptic = (ms = 4) => {
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(ms);
      }
    } catch {
      // ignore unsupported/blocked vibration
    }
  };

  resetBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const defVal = clamp(opts.defaultValue ?? 0, opts.min, opts.max);
    if (Math.abs(current - defVal) > 0.0001) {
      current = defVal;
      triggerHaptic(4);
      renderDynamic();
      opts.onInput(current);
      opts.onCommit?.(current);
    }
  });

  el.addEventListener('pointerdown', (e) => {
    if ((e.target as HTMLElement).closest('button')) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    pointerId = e.pointerId;
    startX = e.clientX;
    startVal = current;
    moved = false;
    setScrubbing(true);
    renderDynamic();
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  });

  el.addEventListener('pointermove', (e) => {
    if (!dragging || e.pointerId !== pointerId) return;
    const dx = e.clientX - startX;
    if (Math.abs(dx) > 2) moved = true;
    const scale = getAnalogScaleConfig(opts.min, opts.max);
    const pxPerUnit = (opts.compact ? 50 : 70) / scale.majorStep;
    const next = snapToStep(startVal - dx / pxPerUnit, opts.min, opts.max, opts.step ?? 1);
    if (next !== current) {
      const prev = current;
      const defVal = clamp(opts.defaultValue ?? 0, opts.min, opts.max);
      current = next;
      if (Math.abs(prev - defVal) > 1e-4 && (Math.abs(next - defVal) <= 1e-4 || (prev - defVal) * (next - defVal) < 0)) {
        triggerHaptic(4);
      }
      renderDynamic();
      opts.onInput(current);
    }
  });

  const endDrag = (e: PointerEvent) => {
    if (!dragging || e.pointerId !== pointerId) return;
    const wasMoved = moved;
    setScrubbing(false);
    pointerId = -1;
    if (wasMoved) {
      renderDynamic();
      opts.onCommit?.(current);
    } else {
      const now = Date.now();
      if (now - lastTap < 320) {
        const defVal = clamp(opts.defaultValue ?? 0, opts.min, opts.max);
        if (Math.abs(current - defVal) > 0.001) {
          current = defVal;
          triggerHaptic(4);
          opts.onInput(current);
          opts.onCommit?.(current);
        }
        lastTap = 0;
      } else {
        lastTap = now;
      }
      renderDynamic();
    }
  };

  el.addEventListener('pointerup', endDrag);
  el.addEventListener('pointercancel', endDrag);

  el.addEventListener(
    'wheel',
    (e) => {
      const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : -e.deltaY;
      if (Math.abs(delta) < 1) return;
      e.preventDefault();
      const s = opts.step ?? 1;
      const dir = delta > 0 ? 1 : -1;
      const next = snapToStep(current + dir * s, opts.min, opts.max, s);
      if (next !== current) {
        current = next;
        renderDynamic();
        opts.onInput(current);
        opts.onCommit?.(current);
      }
    },
    { passive: false },
  );

  el.addEventListener('keydown', (e) => {
    const step = opts.step ?? 1;
    const coarse = e.shiftKey ? step * 5 : step;
    let next = current;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') next = snapToStep(current + coarse, opts.min, opts.max, step);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') next = snapToStep(current - coarse, opts.min, opts.max, step);
    else if (e.key === 'Home') next = opts.min;
    else if (e.key === 'End') next = opts.max;
    else if (e.key === 'Backspace' || e.key === 'Delete' || e.key === '0') next = clamp(opts.defaultValue ?? 0, opts.min, opts.max);
    else return;
    e.preventDefault();
    current = next;
    renderDynamic();
    opts.onInput(current);
    opts.onCommit?.(current);
  });

  renderStaticMeta();
  renderDynamic();

  return {
    el,
    setValue(val: number) {
      current = clamp(val, opts.min, opts.max);
      renderDynamic();
    },
    updateConfig(patch: Partial<VernierOptions>) {
      opts = { ...opts, ...patch };
      current = clamp(patch.value ?? current, opts.min, opts.max);
      renderStaticMeta();
      renderDynamic();
    },
  };
}
