import { clamp } from '../engine/edit-math.ts';

export interface TactileDialConfig {
  label: string;
  icon?: string;
  min: number;
  max: number;
  step: number;
  defaultValue: number;
  value: number;
  /** Divisor to turn internal value into displayed scale units (e.g. 10 for -100..100 -> -10..10, 0.2 for -2..2 EV -> -10..10). */
  displayScale?: number;
  /** Spacing between major numbered tick labels in display units (defaults to 2). */
  tickStep?: number;
  /** Whether to show explicit '+' sign for positive numbers. */
  signed?: boolean;
  /** Number of minor tick marks between consecutive major ticks (defaults to 1). */
  minorTicks?: number;
  /** Pixels between consecutive major ticks. */
  majorPx?: number;
  /** Optional accent dot color for skeuomorphic vertical drum barrels. */
  dotColor?: string;
  /** Override value formatter (e.g. "-1.6°", "42°", "1.5×"). */
  format?: (val: number) => string;
  /** Override major tick label formatter. */
  formatTick?: (displayVal: number) => string;
  onFocus?: () => void;
  onInput: (val: number) => void;
  onCommit?: (val: number) => void;
}

export interface TactileDialHandle {
  el: HTMLElement;
  setValue: (val: number) => void;
  setActive: (on: boolean) => void;
  updateConfig: (patch: Partial<TactileDialConfig>) => void;
}

export function fmtTenths(val: number, displayScale = 10, signed = true): string {
  const scaled = val / displayScale;
  const rounded = Math.abs(scaled) < 0.05 ? 0 : scaled;
  if (rounded === 0) return '0.0';
  return `${signed && rounded > 0 ? '+' : ''}${rounded.toFixed(1)}`;
}

function snapValue(raw: number, min: number, max: number, step: number): number {
  const s = Math.max(1e-5, step);
  const clamped = clamp(raw, min, max);
  const snapped = Math.round((clamped - min) / s) * s + min;
  return clamp(Number(snapped.toFixed(4)), min, max);
}

function setScrubbing(on: boolean): void {
  if (on) document.documentElement.dataset.scrubbing = 'true';
  else delete document.documentElement.dataset.scrubbing;
}

function isModified(val: number, def: number, step: number): boolean {
  return Math.abs(val - def) >= Math.max(step * 0.49, 0.001);
}

/**
 * Braun/Leica-inspired vertical cylindrical scroll drum used across Fix and Effects.
 * Higher values sit toward the top; dragging UP increases value, double-tap resets.
 */
export function createVerticalDrum(initial: TactileDialConfig): TactileDialHandle {
  let cfg: TactileDialConfig = { ...initial };
  let value = snapValue(cfg.value, cfg.min, cfg.max, cfg.step);

  const el = document.createElement('div');
  el.className = 'oms-vdrum';
  el.style.setProperty('--vdrum-dot', cfg.dotColor ?? '#D4D6DC');

  const head = document.createElement('div');
  head.className = 'oms-vdrum-head';

  const icEl = document.createElement('span');
  icEl.className = 'oms-vdrum-ic';
  icEl.innerHTML = cfg.icon ?? '';
  icEl.hidden = !cfg.icon;

  const valEl = document.createElement('span');
  valEl.className = 'oms-vdrum-val tabular-nums';

  head.append(icEl, valEl);

  const shell = document.createElement('div');
  shell.className = 'oms-vdrum-shell';

  const track = document.createElement('div');
  track.className = 'oms-vdrum-track';
  track.setAttribute('role', 'slider');
  track.setAttribute('tabindex', '0');
  track.setAttribute('aria-label', cfg.label);

  const knurl = document.createElement('div');
  knurl.className = 'oms-vdrum-knurl';
  knurl.setAttribute('aria-hidden', 'true');

  const ruler = document.createElement('div');
  ruler.className = 'oms-vdrum-ruler';

  track.append(knurl, ruler);

  const needleL = document.createElement('span');
  needleL.className = 'oms-vdrum-needle is-l';
  needleL.setAttribute('aria-hidden', 'true');

  const needleR = document.createElement('span');
  needleR.className = 'oms-vdrum-needle is-r';
  needleR.setAttribute('aria-hidden', 'true');

  shell.append(track, needleL, needleR);

  const lblEl = document.createElement('span');
  lblEl.className = 'oms-vdrum-lbl';
  lblEl.textContent = cfg.label;

  el.append(head, shell, lblEl);

  let majorPx = cfg.majorPx ?? 19;
  let dispScale = cfg.displayScale ?? 10;
  let tickStep = cfg.tickStep ?? 2;
  let dMin = cfg.min / dispScale;
  let dMax = cfg.max / dispScale;
  let tickRefs: { yFromMax: number; el: HTMLElement; dot: HTMLElement; num: HTMLElement }[] = [];

  const formatReadout = (v: number) =>
    cfg.format ? cfg.format(v) : fmtTenths(v, dispScale, cfg.signed ?? true);

  const buildRuler = () => {
    dispScale = cfg.displayScale ?? 10;
    tickStep = cfg.tickStep ?? 2;
    majorPx = cfg.majorPx ?? 19;
    dMin = cfg.min / dispScale;
    dMax = cfg.max / dispScale;

    ruler.innerHTML = '';
    tickRefs = [];
    const startIdx = Math.ceil(dMin / tickStep - 1e-6);
    const endIdx = Math.floor(dMax / tickStep + 1e-6);
    for (let i = startIdx; i <= endIdx; i++) {
      const dv = Number((i * tickStep).toFixed(3));
      const yFromMax = ((dMax - dv) / tickStep) * majorPx;

      const tick = document.createElement('div');
      tick.className = `oms-vdrum-tick${Math.abs(dv) < 1e-4 ? ' is-zero' : ''}`;
      tick.style.top = `${yFromMax}px`;
      const lbl = cfg.formatTick ? cfg.formatTick(dv) : String(Math.abs(dv) < 1e-4 ? 0 : dv);
      const dot = document.createElement('i');
      dot.className = 'oms-vdrum-dot';
      const num = document.createElement('span');
      num.className = 'oms-vdrum-num';
      num.textContent = lbl;
      tick.append(dot, num);
      ruler.appendChild(tick);
      tickRefs.push({ yFromMax, el: tick, dot, num });
    }
    ruler.style.height = `${Math.max(1, ((dMax - dMin) / tickStep) * majorPx)}px`;
  };

  const syncVisual = () => {
    const dv = value / dispScale;
    const yFromMax = ((dMax - dv) / tickStep) * majorPx;
    ruler.style.transform = `translate3d(0, ${-yFromMax.toFixed(2)}px, 0)`;
    knurl.style.backgroundPositionY = `${(-yFromMax).toFixed(1)}px`;
    for (const t of tickRefs) {
      const absDist = Math.abs(t.yFromMax - yFromMax);
      const dist = Math.min(1, absDist / 48);
      const curve = Math.cos(dist * Math.PI * 0.48);
      t.dot.style.transform = `scale(${(0.45 + curve * 0.78).toFixed(2)})`;
      t.dot.style.opacity = (0.22 + curve * 0.78).toFixed(2);
      t.num.style.transform = `scale(${(0.76 + curve * 0.24).toFixed(2)})`;
      t.num.style.opacity = (0.22 + curve * 0.78).toFixed(2);
      t.el.classList.toggle('is-center', absDist < majorPx * 0.45);
    }
    valEl.textContent = formatReadout(value);
    const mod = isModified(value, cfg.defaultValue, cfg.step);
    el.classList.toggle('is-mod', mod);
    track.setAttribute('aria-valuemin', String(cfg.min));
    track.setAttribute('aria-valuemax', String(cfg.max));
    track.setAttribute('aria-valuenow', String(value));
    track.setAttribute('aria-valuetext', formatReadout(value));
  };

  const emitReset = () => {
    const next = snapValue(cfg.defaultValue, cfg.min, cfg.max, cfg.step);
    if (Math.abs(next - value) < 1e-5) return;
    value = next;
    syncVisual();
    cfg.onInput(value);
    cfg.onCommit?.(value);
  };

  let dragging = false;
  let startY = 0;
  let startVal = value;
  let changed = false;
  let lastTapTs = 0;

  track.addEventListener('pointerdown', (e) => {
    cfg.onFocus?.();
    const now = Date.now();
    if (e.pointerType === 'touch' && now - lastTapTs < 280) {
      lastTapTs = 0;
      emitReset();
      e.preventDefault();
      return;
    }
    lastTapTs = now;
    dragging = true;
    changed = false;
    startY = e.clientY;
    startVal = value;
    track.setPointerCapture(e.pointerId);
    el.classList.add('is-dragging');
    setScrubbing(true);
    e.preventDefault();
  });

  track.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const dy = e.clientY - startY;
    // Higher numbers sit at top; drag UP (negative dy) increases value naturally.
    const unitsPerPx = (tickStep * dispScale) / majorPx;
    const raw = startVal - dy * unitsPerPx * 0.72;
    const next = snapValue(raw, cfg.min, cfg.max, cfg.step);
    if (Math.abs(next - value) < 1e-5) return;
    const prevSide = Math.sign(value - cfg.defaultValue);
    const nextSide = Math.sign(next - cfg.defaultValue);
    if (prevSide !== 0 && nextSide === 0) {
      try { navigator.vibrate?.(4); } catch { /* ignore */ }
    }
    value = next;
    changed = true;
    syncVisual();
    cfg.onInput(value);
  });

  const endDrag = () => {
    if (!dragging) return;
    dragging = false;
    el.classList.remove('is-dragging');
    setScrubbing(false);
    if (changed) {
      changed = false;
      cfg.onCommit?.(value);
    }
  };
  track.addEventListener('pointerup', endDrag);
  track.addEventListener('pointercancel', endDrag);

  track.addEventListener('dblclick', (e) => {
    e.preventDefault();
    emitReset();
  });

  track.addEventListener('wheel', (e) => {
    e.preventDefault();
    cfg.onFocus?.();
    const dir = e.deltaY < 0 ? 1 : -1;
    const mult = e.shiftKey ? 5 : 1;
    const next = snapValue(value + dir * cfg.step * mult, cfg.min, cfg.max, cfg.step);
    if (Math.abs(next - value) < 1e-5) return;
    value = next;
    syncVisual();
    cfg.onInput(value);
    cfg.onCommit?.(value);
  }, { passive: false });

  track.addEventListener('keydown', (e) => {
    let next = value;
    const mult = e.shiftKey ? 5 : 1;
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') next = value + cfg.step * mult;
    else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') next = value - cfg.step * mult;
    else if (e.key === 'Home') next = cfg.min;
    else if (e.key === 'End') next = cfg.max;
    else if (e.key === 'Backspace' || e.key === 'Delete') next = cfg.defaultValue;
    else return;
    e.preventDefault();
    cfg.onFocus?.();
    const snapped = snapValue(next, cfg.min, cfg.max, cfg.step);
    if (Math.abs(snapped - value) < 1e-5) return;
    value = snapped;
    syncVisual();
    cfg.onInput(value);
    cfg.onCommit?.(value);
  });

  track.addEventListener('focus', () => cfg.onFocus?.());

  buildRuler();
  syncVisual();

  return {
    el,
    setValue(v: number) {
      if (dragging) return;
      value = snapValue(v, cfg.min, cfg.max, cfg.step);
      syncVisual();
    },
    setActive(on: boolean) {
      el.classList.toggle('is-active', on);
    },
    updateConfig(patch: Partial<TactileDialConfig>) {
      cfg = { ...cfg, ...patch };
      if (patch.label !== undefined) {
        lblEl.textContent = cfg.label;
        track.setAttribute('aria-label', cfg.label);
      }
      if (patch.icon !== undefined) {
        icEl.innerHTML = cfg.icon ?? '';
        icEl.hidden = !cfg.icon;
      }
      if (patch.dotColor !== undefined) {
        el.style.setProperty('--vdrum-dot', cfg.dotColor ?? '#D4D6DC');
      }
      value = snapValue(patch.value ?? value, cfg.min, cfg.max, cfg.step);
      buildRuler();
      syncVisual();
    },
  };
}

/**
 * Recessed horizontal barrel wheel matching Film Strength, Colour (Richness/Brightness/Hue),
 * Crop Straighten, and Spot Feather/Size controls in the mockups.
 */
export function createHorizontalWheel(initial: TactileDialConfig): TactileDialHandle {
  let cfg: TactileDialConfig = { ...initial };
  let value = snapValue(cfg.value, cfg.min, cfg.max, cfg.step);

  const el = document.createElement('div');
  el.className = 'oms-hwheel';

  const meta = document.createElement('div');
  meta.className = 'oms-hwheel-meta';
  const icEl = document.createElement('span');
  icEl.className = 'oms-hwheel-ic';
  icEl.innerHTML = cfg.icon ?? '';
  icEl.hidden = !cfg.icon;
  const lblEl = document.createElement('span');
  lblEl.className = 'oms-hwheel-lbl';
  lblEl.textContent = cfg.label;
  meta.append(icEl, lblEl);

  const hit = document.createElement('div');
  hit.className = 'oms-hwheel-hit';

  const track = document.createElement('div');
  track.className = 'oms-hwheel-track';
  track.setAttribute('role', 'slider');
  track.setAttribute('tabindex', '0');
  track.setAttribute('aria-label', cfg.label);

  const ruler = document.createElement('div');
  ruler.className = 'oms-hwheel-ruler';

  const pipT = document.createElement('span');
  pipT.className = 'oms-hwheel-pip is-t';
  pipT.setAttribute('aria-hidden', 'true');
  const pipB = document.createElement('span');
  pipB.className = 'oms-hwheel-pip is-b';
  pipB.setAttribute('aria-hidden', 'true');

  track.append(ruler, pipT, pipB);
  hit.appendChild(track);

  const valEl = document.createElement('span');
  valEl.className = 'oms-hwheel-val tabular-nums';

  el.append(meta, hit, valEl);

  let majorPx = cfg.majorPx ?? 32;
  let dispScale = cfg.displayScale ?? 10;
  let tickStep = cfg.tickStep ?? 2;
  let dMin = cfg.min / dispScale;
  let dMax = cfg.max / dispScale;

  const formatReadout = (v: number) =>
    cfg.format ? cfg.format(v) : fmtTenths(v, dispScale, cfg.signed ?? true);

  const buildRuler = () => {
    dispScale = cfg.displayScale ?? 10;
    tickStep = cfg.tickStep ?? 2;
    majorPx = cfg.majorPx ?? 32;
    dMin = cfg.min / dispScale;
    dMax = cfg.max / dispScale;
    const minorCount = cfg.minorTicks ?? 1;

    ruler.innerHTML = '';
    const startIdx = Math.ceil(dMin / tickStep - 1e-6);
    const endIdx = Math.floor(dMax / tickStep + 1e-6);
    for (let i = startIdx; i <= endIdx; i++) {
      const dv = Number((i * tickStep).toFixed(3));
      const xFromMin = ((dv - dMin) / tickStep) * majorPx;

      const tick = document.createElement('div');
      tick.className = `oms-hwheel-tick${Math.abs(dv) < 1e-4 ? ' is-zero' : ''}`;
      tick.style.left = `${xFromMin}px`;
      const lbl = cfg.formatTick ? cfg.formatTick(dv) : String(Math.abs(dv) < 1e-4 ? 0 : dv);
      tick.innerHTML = `<span>${lbl}</span><i class="oms-ht-dot"></i>`;
      ruler.appendChild(tick);

      if (i < endIdx && minorCount > 0) {
        for (let m = 1; m <= minorCount; m++) {
          const mx = xFromMin + (m / (minorCount + 1)) * majorPx;
          const mt = document.createElement('span');
          mt.className = 'oms-hwheel-minor';
          mt.style.left = `${mx}px`;
          ruler.appendChild(mt);
        }
      }
    }
    ruler.style.width = `${Math.max(1, ((dMax - dMin) / tickStep) * majorPx)}px`;
  };

  const syncVisual = () => {
    const dv = value / dispScale;
    const xFromMin = ((dv - dMin) / tickStep) * majorPx;
    ruler.style.transform = `translate3d(${-xFromMin.toFixed(2)}px, -50%, 0)`;
    valEl.textContent = formatReadout(value);
    const mod = isModified(value, cfg.defaultValue, cfg.step);
    el.classList.toggle('is-mod', mod);
    track.setAttribute('aria-valuemin', String(cfg.min));
    track.setAttribute('aria-valuemax', String(cfg.max));
    track.setAttribute('aria-valuenow', String(value));
    track.setAttribute('aria-valuetext', formatReadout(value));
  };

  const emitReset = () => {
    const next = snapValue(cfg.defaultValue, cfg.min, cfg.max, cfg.step);
    if (Math.abs(next - value) < 1e-5) return;
    value = next;
    syncVisual();
    cfg.onInput(value);
    cfg.onCommit?.(value);
  };

  let dragging = false;
  let startX = 0;
  let startVal = value;
  let changed = false;
  let lastTapTs = 0;

  hit.addEventListener('pointerdown', (e) => {
    cfg.onFocus?.();
    const now = Date.now();
    if (e.pointerType === 'touch' && now - lastTapTs < 280) {
      lastTapTs = 0;
      emitReset();
      e.preventDefault();
      return;
    }
    lastTapTs = now;
    dragging = true;
    changed = false;
    startX = e.clientX;
    startVal = value;
    hit.setPointerCapture(e.pointerId);
    el.classList.add('is-dragging');
    setScrubbing(true);
    e.preventDefault();
  });

  hit.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const dx = e.clientX - startX;
    // Direct intuitive slider motion: drag RIGHT increases value.
    const unitsPerPx = (tickStep * dispScale) / majorPx;
    const raw = startVal + dx * unitsPerPx * 0.9;
    const next = snapValue(raw, cfg.min, cfg.max, cfg.step);
    if (Math.abs(next - value) < 1e-5) return;
    const prevSide = Math.sign(value - cfg.defaultValue);
    const nextSide = Math.sign(next - cfg.defaultValue);
    if (prevSide !== 0 && nextSide === 0) {
      try { navigator.vibrate?.(4); } catch { /* ignore */ }
    }
    value = next;
    changed = true;
    syncVisual();
    cfg.onInput(value);
  });

  const endDrag = () => {
    if (!dragging) return;
    dragging = false;
    el.classList.remove('is-dragging');
    setScrubbing(false);
    if (changed) {
      changed = false;
      cfg.onCommit?.(value);
    }
  };
  hit.addEventListener('pointerup', endDrag);
  hit.addEventListener('pointercancel', endDrag);

  hit.addEventListener('dblclick', (e) => {
    e.preventDefault();
    emitReset();
  });

  hit.addEventListener('wheel', (e) => {
    e.preventDefault();
    cfg.onFocus?.();
    const dir = (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : -e.deltaY) > 0 ? 1 : -1;
    const mult = e.shiftKey ? 5 : 1;
    const next = snapValue(value + dir * cfg.step * mult, cfg.min, cfg.max, cfg.step);
    if (Math.abs(next - value) < 1e-5) return;
    value = next;
    syncVisual();
    cfg.onInput(value);
    cfg.onCommit?.(value);
  }, { passive: false });

  track.addEventListener('keydown', (e) => {
    let next = value;
    const mult = e.shiftKey ? 5 : 1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') next = value + cfg.step * mult;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') next = value - cfg.step * mult;
    else if (e.key === 'Home') next = cfg.min;
    else if (e.key === 'End') next = cfg.max;
    else if (e.key === 'Backspace' || e.key === 'Delete') next = cfg.defaultValue;
    else return;
    e.preventDefault();
    cfg.onFocus?.();
    const snapped = snapValue(next, cfg.min, cfg.max, cfg.step);
    if (Math.abs(snapped - value) < 1e-5) return;
    value = snapped;
    syncVisual();
    cfg.onInput(value);
    cfg.onCommit?.(value);
  });

  track.addEventListener('focus', () => cfg.onFocus?.());

  buildRuler();
  syncVisual();

  return {
    el,
    setValue(v: number) {
      if (dragging) return;
      value = snapValue(v, cfg.min, cfg.max, cfg.step);
      syncVisual();
    },
    setActive(on: boolean) {
      el.classList.toggle('is-active', on);
    },
    updateConfig(patch: Partial<TactileDialConfig>) {
      cfg = { ...cfg, ...patch };
      if (patch.label !== undefined) {
        lblEl.textContent = cfg.label;
        track.setAttribute('aria-label', cfg.label);
      }
      if (patch.icon !== undefined) {
        icEl.innerHTML = cfg.icon ?? '';
        icEl.hidden = !cfg.icon;
      }
      value = snapValue(patch.value ?? value, cfg.min, cfg.max, cfg.step);
      buildRuler();
      syncVisual();
    },
  };
}
