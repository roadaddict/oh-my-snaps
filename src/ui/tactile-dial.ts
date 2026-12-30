import { clamp } from '../engine/edit-math.ts';
import { hapticDetent, hapticTick } from './haptics.ts';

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
  /** Optional accent dot color for skeuomorphic vertical drum barrels and horizontal wheels. */
  dotColor?: string;
  /** Optional per-tick semantic dot color resolver (receives display units, e.g. -10..+10). */
  dotColorForValue?: (displayVal: number) => string;
  /** Enable directional axis-locking so horizontal swipes scroll the enclosing drum rail natively. */
  allowHorizontalScroll?: boolean;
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
 * Higher values sit toward the top; dragging DOWN rolls higher values under the center needle, double-tap resets.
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
      if (cfg.dotColorForValue) dot.style.background = cfg.dotColorForValue(dv);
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
    hapticDetent();
    value = next;
    syncVisual();
    cfg.onInput(value);
    cfg.onCommit?.(value);
  };

  let dragging = false;
  let pending = false;
  let axis: 'none' | 'v' | 'h' = 'none';
  let startX = 0;
  let startY = 0;
  let startVal = value;
  let startScrollLeft = 0;
  let scrollEl: HTMLElement | null = null;
  let changed = false;
  let lastTapTs = 0;

  const beginVerticalDrag = (pointerId: number) => {
    dragging = true;
    el.classList.add('is-dragging');
    setScrubbing(true);
    cfg.onFocus?.();
    try {
      track.setPointerCapture(pointerId);
    } catch {
      // ignore
    }
  };

  track.addEventListener('pointerdown', (e) => {
    const now = Date.now();
    if (e.pointerType === 'touch' && now - lastTapTs < 280) {
      lastTapTs = 0;
      emitReset();
      e.preventDefault();
      return;
    }
    lastTapTs = now;
    pending = true;
    dragging = false;
    changed = false;
    axis = 'none';
    startX = e.clientX;
    startY = e.clientY;
    startVal = value;
    scrollEl = cfg.allowHorizontalScroll ? track.closest<HTMLElement>('.oms-vdrum-rail') : null;
    startScrollLeft = scrollEl?.scrollLeft ?? 0;

    if (!cfg.allowHorizontalScroll) {
      axis = 'v';
      beginVerticalDrag(e.pointerId);
      e.preventDefault();
      return;
    }
    if (e.pointerType === 'mouse') {
      try {
        track.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      e.preventDefault();
    }
  });

  track.addEventListener('pointermove', (e) => {
    if (!pending) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;

    if (axis === 'none') {
      if (Math.hypot(dx, dy) < 5) return;
      if (scrollEl && Math.abs(dx) > Math.abs(dy) * 1.15) {
        axis = 'h';
      } else {
        axis = 'v';
        beginVerticalDrag(e.pointerId);
      }
    }

    if (axis === 'h') {
      if (e.pointerType === 'mouse' && scrollEl) {
        scrollEl.scrollLeft = startScrollLeft - dx;
      }
      return;
    }

    if (!dragging) return;
    // Physical drum motion: higher numbers sit at top, so dragging DOWN (positive dy) rolls the drum down and increases value.
    const unitsPerPx = (tickStep * dispScale) / majorPx;
    const raw = startVal + dy * unitsPerPx * 0.72;
    const next = snapValue(raw, cfg.min, cfg.max, cfg.step);
    if (Math.abs(next - value) < 1e-5) return;
    const prevSide = Math.sign(value - cfg.defaultValue);
    const nextSide = Math.sign(next - cfg.defaultValue);
    if (prevSide !== 0 && nextSide === 0) hapticDetent();
    else hapticTick();
    value = next;
    changed = true;
    syncVisual();
    cfg.onInput(value);
  });

  const endDrag = () => {
    if (!pending && !dragging) return;
    const wasDragging = dragging;
    const wasChanged = changed;
    pending = false;
    dragging = false;
    axis = 'none';
    changed = false;
    if (wasDragging) {
      el.classList.remove('is-dragging');
      setScrubbing(false);
      if (wasChanged) cfg.onCommit?.(value);
    }
  };
  track.addEventListener('pointerup', endDrag);
  track.addEventListener('pointercancel', endDrag);

  track.addEventListener('dblclick', (e) => {
    e.preventDefault();
    emitReset();
  });

  track.addEventListener('wheel', (e) => {
    if (cfg.allowHorizontalScroll && Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    e.preventDefault();
    cfg.onFocus?.();
    const dir = e.deltaY < 0 ? 1 : -1;
    const mult = e.shiftKey ? 5 : 1;
    const next = snapValue(value + dir * cfg.step * mult, cfg.min, cfg.max, cfg.step);
    if (Math.abs(next - value) < 1e-5) return;
    const crossedZero =
      Math.sign(value - cfg.defaultValue) !== 0 && Math.sign(next - cfg.defaultValue) === 0;
    if (crossedZero) hapticDetent();
    else hapticTick();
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
  el.style.setProperty('--hwheel-dot', cfg.dotColor ?? '#C8CCD4');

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

  const knurl = document.createElement('div');
  knurl.className = 'oms-hwheel-knurl';
  knurl.setAttribute('aria-hidden', 'true');

  const needle = document.createElement('span');
  needle.className = 'oms-hwheel-needle';
  needle.setAttribute('aria-hidden', 'true');

  track.append(ruler, knurl, needle);
  hit.appendChild(track);

  const valEl = document.createElement('span');
  valEl.className = 'oms-hwheel-val tabular-nums';

  el.append(meta, hit, valEl);

  let majorPx = cfg.majorPx ?? 36;
  let dispScale = cfg.displayScale ?? 10;
  let tickStep = cfg.tickStep ?? 2;
  let dMin = cfg.min / dispScale;
  let dMax = cfg.max / dispScale;
  let numRefs: { xFromMin: number; el: HTMLElement }[] = [];
  let dotRefs: { xFromMin: number; el: HTMLElement }[] = [];

  const formatReadout = (v: number) =>
    cfg.format ? cfg.format(v) : fmtTenths(v, dispScale, cfg.signed ?? true);

  const buildRuler = () => {
    dispScale = cfg.displayScale ?? 10;
    tickStep = cfg.tickStep ?? 2;
    majorPx = cfg.majorPx ?? 36;
    dMin = cfg.min / dispScale;
    dMax = cfg.max / dispScale;

    ruler.innerHTML = '';
    numRefs = [];
    dotRefs = [];
    const startIdx = Math.ceil(dMin / tickStep - 1e-6);
    const endIdx = Math.floor(dMax / tickStep + 1e-6);
    for (let i = startIdx; i <= endIdx; i++) {
      const dv = Number((i * tickStep).toFixed(3));
      const xFromMin = ((dv - dMin) / tickStep) * majorPx;

      const num = document.createElement('span');
      num.className = `oms-hwheel-num${Math.abs(dv) < 1e-4 ? ' is-zero' : ''}`;
      num.style.left = `${xFromMin}px`;
      num.textContent = cfg.formatTick ? cfg.formatTick(dv) : String(Math.abs(dv) < 1e-4 ? 0 : dv);
      ruler.appendChild(num);
      numRefs.push({ xFromMin, el: num });

      if (i < endIdx) {
        const midDv = Number(((i + 0.5) * tickStep).toFixed(3));
        const mx = xFromMin + majorPx * 0.5;
        const dot = document.createElement('i');
        dot.className = 'oms-hwheel-dot';
        dot.style.left = `${mx}px`;
        if (cfg.dotColorForValue) dot.style.background = cfg.dotColorForValue(midDv);
        ruler.appendChild(dot);
        dotRefs.push({ xFromMin: mx, el: dot });
      }
    }
    ruler.style.width = `${Math.max(1, ((dMax - dMin) / tickStep) * majorPx)}px`;
  };

  const syncVisual = () => {
    const dv = value / dispScale;
    const xFromMin = ((dv - dMin) / tickStep) * majorPx;
    ruler.style.transform = `translate3d(${-xFromMin.toFixed(2)}px, -50%, 0)`;
    knurl.style.backgroundPositionX = `${(-xFromMin).toFixed(1)}px`;
    let nearestEl: HTMLElement | null = null;
    let nearestDist = Infinity;
    for (const n of numRefs) {
      const absDist = Math.abs(n.xFromMin - xFromMin);
      const dist = Math.min(1, absDist / 92);
      const curve = Math.cos(dist * Math.PI * 0.48);
      n.el.style.transform = `translateX(-50%) scale(${(0.84 + curve * 0.16).toFixed(2)})`;
      n.el.style.opacity = (0.2 + curve * 0.8).toFixed(2);
      if (absDist < nearestDist) {
        nearestDist = absDist;
        nearestEl = n.el;
      }
      n.el.classList.remove('is-center');
    }
    if (nearestEl && nearestDist < majorPx * 0.48) nearestEl.classList.add('is-center');
    for (const d of dotRefs) {
      const dist = Math.min(1, Math.abs(d.xFromMin - xFromMin) / 92);
      const curve = Math.cos(dist * Math.PI * 0.48);
      d.el.style.transform = `translateX(-50%) scale(${(0.55 + curve * 0.55).toFixed(2)})`;
      d.el.style.opacity = (0.24 + curve * 0.76).toFixed(2);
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
    hapticDetent();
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
    // Physical barrel motion: higher numbers sit to the right, so dragging LEFT (negative dx) rolls the wheel left and increases value.
    const unitsPerPx = (tickStep * dispScale) / majorPx;
    const raw = startVal - dx * unitsPerPx * 0.9;
    const next = snapValue(raw, cfg.min, cfg.max, cfg.step);
    if (Math.abs(next - value) < 1e-5) return;
    const prevSide = Math.sign(value - cfg.defaultValue);
    const nextSide = Math.sign(next - cfg.defaultValue);
    if (prevSide !== 0 && nextSide === 0) hapticDetent();
    else hapticTick();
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
    const crossedZero =
      Math.sign(value - cfg.defaultValue) !== 0 && Math.sign(next - cfg.defaultValue) === 0;
    if (crossedZero) hapticDetent();
    else hapticTick();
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
      if (patch.dotColor !== undefined) {
        el.style.setProperty('--hwheel-dot', cfg.dotColor ?? '#C8CCD4');
      }
      value = snapValue(patch.value ?? value, cfg.min, cfg.max, cfg.step);
      buildRuler();
      syncVisual();
    },
  };
}

/**
 * Horizontally scrollable rail of vertical drums with peeking half-dial sizing,
 * subtle edge fade scrims, and desktop mouse drag-to-scroll outside drum tracks.
 */
export function createDrumRail(items: HTMLElement[]): {
  wrap: HTMLElement;
  rail: HTMLElement;
  dispose: () => void;
} {
  const wrap = document.createElement('div');
  wrap.className = 'oms-vdrum-rail-wrap';

  const rail = document.createElement('div');
  rail.className = 'oms-vdrum-rail no-scrollbar';
  for (const item of items) rail.appendChild(item);
  wrap.appendChild(rail);

  const syncEdges = () => {
    const maxScroll = Math.max(0, rail.scrollWidth - rail.clientWidth);
    wrap.classList.toggle('can-scroll-left', rail.scrollLeft > 4);
    wrap.classList.toggle('can-scroll-right', maxScroll > 4 && rail.scrollLeft < maxScroll - 4);
  };

  let dragActive = false;
  let dragStartX = 0;
  let dragStartScroll = 0;

  const onPointerDown = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    if ((e.target as HTMLElement).closest('.oms-vdrum-track')) return;
    dragActive = true;
    dragStartX = e.clientX;
    dragStartScroll = rail.scrollLeft;
    rail.classList.add('is-rail-dragging');
    try {
      rail.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    e.preventDefault();
  };
  const onPointerMove = (e: PointerEvent) => {
    if (!dragActive) return;
    rail.scrollLeft = dragStartScroll - (e.clientX - dragStartX);
  };
  const onPointerEnd = () => {
    if (!dragActive) return;
    dragActive = false;
    rail.classList.remove('is-rail-dragging');
  };

  rail.addEventListener('scroll', syncEdges, { passive: true });
  rail.addEventListener('pointerdown', onPointerDown);
  rail.addEventListener('pointermove', onPointerMove);
  rail.addEventListener('pointerup', onPointerEnd);
  rail.addEventListener('pointercancel', onPointerEnd);
  window.addEventListener('resize', syncEdges);

  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(syncEdges) : null;
  ro?.observe(rail);
  requestAnimationFrame(syncEdges);

  return {
    wrap,
    rail,
    dispose() {
      rail.removeEventListener('scroll', syncEdges);
      rail.removeEventListener('pointerdown', onPointerDown);
      rail.removeEventListener('pointermove', onPointerMove);
      rail.removeEventListener('pointerup', onPointerEnd);
      rail.removeEventListener('pointercancel', onPointerEnd);
      window.removeEventListener('resize', syncEdges);
      ro?.disconnect();
    },
  };
}

