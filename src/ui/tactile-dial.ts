import { clamp } from '../engine/edit-math.ts';
import { hapticDetent, hapticTap, hapticTick } from './haptics.ts';
import { ICONS } from './icons.ts';

export const DIAL_MAJOR_PX = {
  vertical: 18,
  horizontalDense: 36,
  horizontal: 38,
} as const;

export const DIAL_PRESETS = {
  signed100: { min: -100, max: 100, step: 5, defaultValue: 0, displayScale: 1, tickStep: 20, minorTicks: 1, signed: true },
  unsigned100: { min: 0, max: 100, step: 5, defaultValue: 0, displayScale: 1, tickStep: 20, minorTicks: 1, signed: false },
  exposureEv: { min: -2, max: 2, step: 0.1, defaultValue: 0, displayScale: 0.02, tickStep: 20, minorTicks: 1, signed: true },
  hueShift: { min: -50, max: 50, step: 2.5, defaultValue: 0, displayScale: 0.5, tickStep: 20, minorTicks: 1, signed: true },
} as const;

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

export function fmtDialValue(val: number, displayScale = 1, signed = true): string {
  const rounded = Math.round(val / displayScale);
  if (rounded === 0) return '0';
  return `${signed && rounded > 0 ? '+' : ''}${rounded}`;
}

export function parseDialInput(
  raw: string,
  opts: { min: number; max: number; step: number; displayScale: number },
): number | null {
  const cleaned = raw
    .trim()
    .replace(/\s*(?:ev|°|×|x|%)\s*$/i, '')
    .replace(/,/g, '.');
  if (!/^[-+]?(?:\d+\.?\d*|\.\d+)$/.test(cleaned)) return null;
  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed)) return null;
  const fineStep = Math.min(opts.step, opts.displayScale);
  return snapValue(parsed * opts.displayScale, opts.min, opts.max, fineStep);
}

function canEditDialDirectly(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(hover: hover) and (pointer: fine)').matches
  );
}

function attachDirectEdit(
  valEl: HTMLElement,
  rootEl: HTMLElement,
  getCfg: () => TactileDialConfig,
  getScale: () => number,
  getValue: () => number,
  getFormatted: (v: number) => string,
  applyValue: (next: number, commit: boolean) => void,
): void {
  const syncTitle = () => {
    if (canEditDialDirectly()) valEl.title = 'Click to enter value';
    else valEl.removeAttribute('title');
  };
  syncTitle();

  valEl.addEventListener('pointerdown', (e) => {
    if (canEditDialDirectly()) e.stopPropagation();
  });

  valEl.addEventListener('click', (e) => {
    if (!canEditDialDirectly()) return;
    e.stopPropagation();
    if (rootEl.classList.contains('is-editing')) return;
    const cfg = getCfg();
    const scale = getScale();
    const startVal = getValue();

    const input = document.createElement('input');
    input.type = 'text';
    input.inputMode = 'decimal';
    input.className = 'oms-dial-input tabular-nums';
    input.setAttribute('aria-label', `Enter ${cfg.label} value`);
    input.value = getFormatted(startVal)
      .replace(/^\+/, '')
      .replace(/\s*(?:ev|°|×|x|%)\s*$/i, '');

    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      input.remove();
      valEl.hidden = false;
      rootEl.classList.remove('is-editing');
    };

    const commitCurrent = () => {
      if (closed) return;
      const curCfg = getCfg();
      const parsed = parseDialInput(input.value, {
        min: curCfg.min,
        max: curCfg.max,
        step: curCfg.step,
        displayScale: getScale(),
      });
      close();
      if (parsed !== null && (Math.abs(parsed - startVal) >= 1e-5 || Math.abs(parsed - getValue()) >= 1e-5)) {
        applyValue(parsed, true);
      }
    };

    input.addEventListener('pointerdown', (ev) => ev.stopPropagation());
    input.addEventListener('click', (ev) => ev.stopPropagation());
    input.addEventListener('keydown', (ev) => {
      ev.stopPropagation();
      if (ev.key === 'Enter') {
        ev.preventDefault();
        commitCurrent();
      } else if (ev.key === 'Escape') {
        ev.preventDefault();
        if (Math.abs(getValue() - startVal) >= 1e-5) applyValue(startVal, false);
        close();
      } else if (ev.key === 'ArrowUp' || ev.key === 'ArrowDown') {
        ev.preventDefault();
        const curCfg = getCfg();
        const fineStep = Math.min(curCfg.step, getScale());
        const mult = ev.shiftKey ? 5 : 1;
        const dir = ev.key === 'ArrowUp' ? 1 : -1;
        const next = snapValue(getValue() + dir * fineStep * mult, curCfg.min, curCfg.max, fineStep);
        applyValue(next, false);
        input.value = getFormatted(next)
          .replace(/^\+/, '')
          .replace(/\s*(?:ev|°|×|x|%)\s*$/i, '');
        input.select();
      }
    });
    input.addEventListener('blur', () => {
      if (closed) return;
      const curCfg = getCfg();
      const parsed = parseDialInput(input.value, {
        min: curCfg.min,
        max: curCfg.max,
        step: curCfg.step,
        displayScale: scale,
      });
      close();
      if (parsed !== null && Math.abs(parsed - startVal) >= 1e-5) {
        applyValue(parsed, true);
      } else if (parsed !== null && Math.abs(parsed - getValue()) >= 1e-5) {
        applyValue(parsed, true);
      }
    });

    rootEl.classList.add('is-editing');
    valEl.hidden = true;
    valEl.insertAdjacentElement('afterend', input);
    input.focus();
    input.select();
  });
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

export function resolveZeroSnapTarget(min: number, max: number, _defaultValue = 0): number | null {
  return min < 0 && max > 0 ? 0 : null;
}

export interface ZeroDetentOptions {
  min: number;
  max: number;
  step: number;
  defaultValue: number;
  unitsPerPx: number;
  holdPx: number;
  breakoutPx: number;
}

export function createZeroDetent(opts: ZeroDetentOptions) {
  let target: number | null = resolveZeroSnapTarget(opts.min, opts.max, opts.defaultValue);
  let detentActive = false;
  let detentAnchor = 0;
  let detentWidth = opts.breakoutPx;
  let anchorVal = opts.defaultValue;
  let anchorCoord = 0;

  return {
    begin(startVal: number, startCoord: number) {
      target = resolveZeroSnapTarget(opts.min, opts.max, opts.defaultValue);
      anchorVal = startVal;
      anchorCoord = startCoord;
      if (target !== null && Math.abs(startVal - target) <= Math.max(opts.step * 0.25, 1e-5)) {
        detentActive = true;
        detentAnchor = startCoord;
        detentWidth = opts.breakoutPx;
      } else {
        detentActive = false;
      }
    },
    move(coord: number, currentVal: number, sign: 1 | -1): { value: number; atDetent: boolean } {
      if (target === null) {
        const raw = anchorVal + sign * (coord - anchorCoord) * opts.unitsPerPx;
        return { value: snapValue(raw, opts.min, opts.max, opts.step), atDetent: false };
      }

      if (detentActive) {
        const delta = coord - detentAnchor;
        if (Math.abs(delta) <= detentWidth) {
          return { value: target, atDetent: true };
        }
        detentActive = false;
        anchorVal = target;
        anchorCoord = detentAnchor + Math.sign(delta) * detentWidth;
        const raw = anchorVal + sign * (coord - anchorCoord) * opts.unitsPerPx;
        return { value: snapValue(raw, opts.min, opts.max, opts.step), atDetent: false };
      }

      const raw = anchorVal + sign * (coord - anchorCoord) * opts.unitsPerPx;
      const prevSide = Math.sign(currentVal - target);
      const rawSide = Math.sign(raw - target);
      const approachUnits = opts.step * 0.6;
      if (prevSide !== 0 && (rawSide !== prevSide || Math.abs(raw - target) <= approachUnits)) {
        detentActive = true;
        detentAnchor = coord;
        detentWidth = opts.holdPx;
        return { value: target, atDetent: true };
      }
      return { value: snapValue(raw, opts.min, opts.max, opts.step), atDetent: false };
    },
  };
}

export const WHEEL_NOTCH_PX = 96;
export const WHEEL_SMOOTH_PX = 80;
export const WHEEL_STEP_COOLDOWN_MS = 55;
export const WHEEL_ZERO_DWELL_MS = 150;
const WHEEL_IDLE_RESET_MS = 400;

export interface WheelAccumulatorOptions {
  notchPx?: number;
  smoothPx?: number;
  cooldownMs?: number;
  idleResetMs?: number;
}

export function createWheelAccumulator(opts: WheelAccumulatorOptions = {}) {
  const notchPx = opts.notchPx ?? WHEEL_NOTCH_PX;
  const smoothPx = opts.smoothPx ?? WHEEL_SMOOTH_PX;
  const cooldownMs = opts.cooldownMs ?? WHEEL_STEP_COOLDOWN_MS;
  const idleResetMs = opts.idleResetMs ?? WHEEL_IDLE_RESET_MS;
  let accum = 0;
  let lastEventTs = -Infinity;
  let blockUntilTs = -Infinity;

  return {
    push(rawDelta: number, deltaMode = 0, nowMs = Date.now()): -1 | 0 | 1 {
      if (!Number.isFinite(rawDelta) || rawDelta === 0) return 0;
      const modeScale = deltaMode === 1 ? 32 : deltaMode === 2 ? 240 : 1;
      const px = rawDelta * modeScale;
      if (nowMs < blockUntilTs) {
        lastEventTs = nowMs;
        return 0;
      }
      if (nowMs - lastEventTs > idleResetMs || (accum !== 0 && Math.sign(px) !== Math.sign(accum))) {
        accum = 0;
      }
      lastEventTs = nowMs;
      const isNotch = deltaMode !== 0 || Math.abs(px) >= notchPx;
      const threshold = isNotch ? notchPx : smoothPx;
      accum += px;
      if (Math.abs(accum) < threshold) return 0;
      const dir: -1 | 1 = accum > 0 ? 1 : -1;
      accum = 0;
      blockUntilTs = nowMs + cooldownMs;
      return dir;
    },
    hold(extraMs: number, nowMs = Date.now()) {
      accum = 0;
      blockUntilTs = Math.max(blockUntilTs, nowMs + extraMs);
    },
    reset() {
      accum = 0;
      lastEventTs = -Infinity;
      blockUntilTs = -Infinity;
    },
  };
}

/**
 * Braun/Leica-inspired vertical cylindrical scroll drum used across Fix and Effects.
 * Higher values sit toward the top; dragging DOWN rolls higher values under the center needle, double-tap resets.
 */
export function createVerticalDrum(initial: TactileDialConfig): TactileDialHandle {
  let cfg: TactileDialConfig = { ...initial };
  const fineStepOf = (c: TactileDialConfig) => Math.min(c.step, c.displayScale ?? 1);
  let value = snapValue(cfg.value, cfg.min, cfg.max, fineStepOf(cfg));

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
  let dispScale = cfg.displayScale ?? 1;
  let tickStep = cfg.tickStep ?? 20;
  let dMin = cfg.min / dispScale;
  let dMax = cfg.max / dispScale;
  let tickRefs: { yFromMax: number; el: HTMLElement; dot: HTMLElement; num: HTMLElement }[] = [];

  const formatReadout = (v: number) =>
    cfg.format ? cfg.format(v) : fmtDialValue(v, dispScale, cfg.signed ?? true);

  const buildRuler = () => {
    dispScale = cfg.displayScale ?? 1;
    tickStep = cfg.tickStep ?? 20;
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
    const mod = isModified(value, cfg.defaultValue, fineStepOf(cfg));
    el.classList.toggle('is-mod', mod);
    track.setAttribute('aria-valuemin', String(cfg.min));
    track.setAttribute('aria-valuemax', String(cfg.max));
    track.setAttribute('aria-valuenow', String(value));
    track.setAttribute('aria-valuetext', formatReadout(value));
  };

  const emitReset = () => {
    const next = snapValue(cfg.defaultValue, cfg.min, cfg.max, fineStepOf(cfg));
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
  let zeroDetent: ReturnType<typeof createZeroDetent> | null = null;
  const wheelAccum = createWheelAccumulator();

  const beginVerticalDrag = (pointerId: number, coordY: number, breakoutPx = 4) => {
    dragging = true;
    const unitsPerPx = ((tickStep * dispScale) / majorPx) * 0.72;
    zeroDetent = createZeroDetent({
      min: cfg.min,
      max: cfg.max,
      step: cfg.step,
      defaultValue: cfg.defaultValue,
      unitsPerPx,
      holdPx: 14,
      breakoutPx,
    });
    zeroDetent.begin(value, coordY);
    el.classList.add('is-dragging');
    el.classList.toggle('is-zero-snapped', resolveZeroSnapTarget(cfg.min, cfg.max, cfg.defaultValue) !== null && Math.abs(value - (resolveZeroSnapTarget(cfg.min, cfg.max, cfg.defaultValue) ?? value)) <= 1e-5);
    setScrubbing(true);
    cfg.onFocus?.();
    try {
      track.setPointerCapture(pointerId);
    } catch {
      // ignore
    }
  };

  track.addEventListener('pointerdown', (e) => {
    wheelAccum.reset();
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
      beginVerticalDrag(e.pointerId, startY, 4);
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
        beginVerticalDrag(e.pointerId, e.clientY, 0);
      }
    }

    if (axis === 'h') {
      if (e.pointerType === 'mouse' && scrollEl) {
        scrollEl.scrollLeft = startScrollLeft - dx;
      }
      return;
    }

    if (!dragging || !zeroDetent) return;
    // Physical drum motion: higher numbers sit at top, so dragging DOWN (positive dy) rolls the drum down and increases value.
    const res = zeroDetent.move(e.clientY, value, 1);
    const next = res.value;
    el.classList.toggle('is-zero-snapped', res.atDetent);
    if (Math.abs(next - value) < 1e-5) return;
    const snapTarget = resolveZeroSnapTarget(cfg.min, cfg.max, cfg.defaultValue) ?? cfg.defaultValue;
    const prevSide = Math.sign(value - snapTarget);
    const nextSide = Math.sign(next - snapTarget);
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
    zeroDetent = null;
    if (wasDragging) {
      el.classList.remove('is-dragging', 'is-zero-snapped');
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
    const evTs = e.timeStamp || Date.now();
    const dir = wheelAccum.push(-e.deltaY, e.deltaMode, evTs);
    if (dir === 0) return;
    cfg.onFocus?.();
    const mult = e.shiftKey ? (cfg.step >= dispScale * 5 - 1e-5 ? 4 : 5) : 1;
    const rawNext = snapValue(value + dir * cfg.step * mult, cfg.min, cfg.max, cfg.step);
    const snapTarget = resolveZeroSnapTarget(cfg.min, cfg.max, cfg.defaultValue);
    let next = rawNext;
    if (
      snapTarget !== null &&
      Math.sign(value - snapTarget) !== 0 &&
      Math.sign(rawNext - snapTarget) !== Math.sign(value - snapTarget) &&
      Math.abs(rawNext - snapTarget) > 1e-5
    ) {
      next = snapTarget;
    }
    if (Math.abs(next - value) < 1e-5) return;
    const targetRef = snapTarget ?? cfg.defaultValue;
    const crossedZero = Math.sign(value - targetRef) !== 0 && Math.sign(next - targetRef) === 0;
    if (crossedZero) {
      wheelAccum.hold(WHEEL_ZERO_DWELL_MS, evTs);
      hapticDetent();
    } else {
      hapticTick();
    }
    value = next;
    syncVisual();
    cfg.onInput(value);
    cfg.onCommit?.(value);
  }, { passive: false });

  track.addEventListener('keydown', (e) => {
    let next = value;
    const mult = e.shiftKey ? (cfg.step >= dispScale * 5 - 1e-5 ? 4 : 5) : 1;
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

  attachDirectEdit(
    valEl,
    el,
    () => cfg,
    () => dispScale,
    () => value,
    formatReadout,
    (next, commit) => {
      cfg.onFocus?.();
      const target = resolveZeroSnapTarget(cfg.min, cfg.max, cfg.defaultValue) ?? cfg.defaultValue;
      if (Math.abs(next - target) <= Math.max(cfg.step * 0.25, 1e-5)) hapticDetent();
      else hapticTick();
      value = next;
      syncVisual();
      cfg.onInput(value);
      if (commit) cfg.onCommit?.(value);
    },
  );

  buildRuler();
  syncVisual();

  return {
    el,
    setValue(v: number) {
      if (dragging) return;
      value = snapValue(v, cfg.min, cfg.max, fineStepOf(cfg));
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
      value = snapValue(patch.value ?? value, cfg.min, cfg.max, fineStepOf(cfg));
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
  const fineStepOf = (c: TactileDialConfig) => Math.min(c.step, c.displayScale ?? 1);
  let value = snapValue(cfg.value, cfg.min, cfg.max, fineStepOf(cfg));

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

  const endWrap = document.createElement('div');
  endWrap.className = 'oms-hwheel-end';

  const resetBtn = document.createElement('button');
  resetBtn.type = 'button';
  resetBtn.className = 'oms-hwheel-reset';
  resetBtn.setAttribute('aria-label', `Reset ${cfg.label}`);
  resetBtn.innerHTML = ICONS.resetSmall;
  resetBtn.disabled = true;
  resetBtn.tabIndex = -1;
  resetBtn.setAttribute('aria-hidden', 'true');

  const valEl = document.createElement('span');
  valEl.className = 'oms-hwheel-val tabular-nums';

  endWrap.append(resetBtn, valEl);
  el.append(meta, hit, endWrap);

  let majorPx = cfg.majorPx ?? 36;
  let dispScale = cfg.displayScale ?? 1;
  let tickStep = cfg.tickStep ?? 20;
  let dMin = cfg.min / dispScale;
  let dMax = cfg.max / dispScale;
  let numRefs: { xFromMin: number; el: HTMLElement }[] = [];
  let dotRefs: { xFromMin: number; el: HTMLElement }[] = [];

  const formatReadout = (v: number) =>
    cfg.format ? cfg.format(v) : fmtDialValue(v, dispScale, cfg.signed ?? true);

  const buildRuler = () => {
    dispScale = cfg.displayScale ?? 1;
    tickStep = cfg.tickStep ?? 20;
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
    const mod = isModified(value, cfg.defaultValue, fineStepOf(cfg));
    el.classList.toggle('is-mod', mod);
    resetBtn.disabled = !mod;
    resetBtn.tabIndex = mod ? 0 : -1;
    resetBtn.setAttribute('aria-hidden', String(!mod));
    track.setAttribute('aria-valuemin', String(cfg.min));
    track.setAttribute('aria-valuemax', String(cfg.max));
    track.setAttribute('aria-valuenow', String(value));
    track.setAttribute('aria-valuetext', formatReadout(value));
  };

  const emitReset = () => {
    const next = snapValue(cfg.defaultValue, cfg.min, cfg.max, fineStepOf(cfg));
    if (Math.abs(next - value) < 1e-5) return;
    hapticDetent();
    value = next;
    syncVisual();
    cfg.onInput(value);
    cfg.onCommit?.(value);
  };

  resetBtn.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
  });
  resetBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    emitReset();
  });

  let dragging = false;
  let changed = false;
  let lastTapTs = 0;
  let zeroDetent: ReturnType<typeof createZeroDetent> | null = null;
  const wheelAccum = createWheelAccumulator();

  hit.addEventListener('pointerdown', (e) => {
    wheelAccum.reset();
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
    const unitsPerPx = ((tickStep * dispScale) / majorPx) * 0.9;
    zeroDetent = createZeroDetent({
      min: cfg.min,
      max: cfg.max,
      step: cfg.step,
      defaultValue: cfg.defaultValue,
      unitsPerPx,
      holdPx: 18,
      breakoutPx: 4,
    });
    zeroDetent.begin(value, e.clientX);
    hit.setPointerCapture(e.pointerId);
    el.classList.add('is-dragging');
    const snapTarget = resolveZeroSnapTarget(cfg.min, cfg.max, cfg.defaultValue);
    el.classList.toggle('is-zero-snapped', snapTarget !== null && Math.abs(value - snapTarget) <= 1e-5);
    setScrubbing(true);
    e.preventDefault();
  });

  hit.addEventListener('pointermove', (e) => {
    if (!dragging || !zeroDetent) return;
    // Physical barrel motion: higher numbers sit to the right, so dragging LEFT (negative dx) rolls the wheel left and increases value.
    const res = zeroDetent.move(e.clientX, value, -1);
    const next = res.value;
    el.classList.toggle('is-zero-snapped', res.atDetent);
    if (Math.abs(next - value) < 1e-5) return;
    const snapTarget = resolveZeroSnapTarget(cfg.min, cfg.max, cfg.defaultValue) ?? cfg.defaultValue;
    const prevSide = Math.sign(value - snapTarget);
    const nextSide = Math.sign(next - snapTarget);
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
    zeroDetent = null;
    el.classList.remove('is-dragging', 'is-zero-snapped');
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
    const rawDelta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : -e.deltaY;
    const evTs = e.timeStamp || Date.now();
    const dir = wheelAccum.push(rawDelta, e.deltaMode, evTs);
    if (dir === 0) return;
    cfg.onFocus?.();
    const mult = e.shiftKey ? (cfg.step >= dispScale * 5 - 1e-5 ? 4 : 5) : 1;
    const rawNext = snapValue(value + dir * cfg.step * mult, cfg.min, cfg.max, cfg.step);
    const snapTarget = resolveZeroSnapTarget(cfg.min, cfg.max, cfg.defaultValue);
    let next = rawNext;
    if (
      snapTarget !== null &&
      Math.sign(value - snapTarget) !== 0 &&
      Math.sign(rawNext - snapTarget) !== Math.sign(value - snapTarget) &&
      Math.abs(rawNext - snapTarget) > 1e-5
    ) {
      next = snapTarget;
    }
    if (Math.abs(next - value) < 1e-5) return;
    const targetRef = snapTarget ?? cfg.defaultValue;
    const crossedZero = Math.sign(value - targetRef) !== 0 && Math.sign(next - targetRef) === 0;
    if (crossedZero) {
      wheelAccum.hold(WHEEL_ZERO_DWELL_MS, evTs);
      hapticDetent();
    } else {
      hapticTick();
    }
    value = next;
    syncVisual();
    cfg.onInput(value);
    cfg.onCommit?.(value);
  }, { passive: false });

  track.addEventListener('keydown', (e) => {
    let next = value;
    const mult = e.shiftKey ? (cfg.step >= dispScale * 5 - 1e-5 ? 4 : 5) : 1;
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

  attachDirectEdit(
    valEl,
    el,
    () => cfg,
    () => dispScale,
    () => value,
    formatReadout,
    (next, commit) => {
      cfg.onFocus?.();
      const target = resolveZeroSnapTarget(cfg.min, cfg.max, cfg.defaultValue) ?? cfg.defaultValue;
      if (Math.abs(next - target) <= Math.max(cfg.step * 0.25, 1e-5)) hapticDetent();
      else hapticTick();
      value = next;
      syncVisual();
      cfg.onInput(value);
      if (commit) cfg.onCommit?.(value);
    },
  );

  buildRuler();
  syncVisual();

  return {
    el,
    setValue(v: number) {
      if (dragging) return;
      value = snapValue(v, cfg.min, cfg.max, fineStepOf(cfg));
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
        resetBtn.setAttribute('aria-label', `Reset ${cfg.label}`);
      }
      if (patch.icon !== undefined) {
        icEl.innerHTML = cfg.icon ?? '';
        icEl.hidden = !cfg.icon;
      }
      if (patch.dotColor !== undefined) {
        el.style.setProperty('--hwheel-dot', cfg.dotColor ?? '#C8CCD4');
      }
      value = snapValue(patch.value ?? value, cfg.min, cfg.max, fineStepOf(cfg));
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

export interface DialGroupSpec {
  id: string;
  label: string;
  items: HTMLElement[];
}

export interface GroupedDialRailHandle {
  wrap: HTMLElement;
  rail: HTMLElement;
  scrollToGroup: (groupId: string, instant?: boolean) => void;
  dispose: () => void;
}

/**
 * Grouped horizontal drum rail for mobile with category tags, hairline dividers,
 * edge fade scrims, and Variant 1 floating smoked-glass Edge Jump Pills.
 */
export function createGroupedDrumRail(groups: readonly DialGroupSpec[]): GroupedDialRailHandle {
  const wrap = document.createElement('div');
  wrap.className = 'oms-vdrum-rail-wrap is-grouped';

  const rail = document.createElement('div');
  rail.className = 'oms-vdrum-rail is-grouped no-scrollbar';

  const groupNodes: { id: string; label: string; el: HTMLElement }[] = [];
  groups.forEach((g, gi) => {
    if (gi > 0) {
      const sep = document.createElement('div');
      sep.className = 'oms-vdrum-grp-sep oms-fade-on-scrub';
      sep.setAttribute('aria-hidden', 'true');
      rail.appendChild(sep);
    }
    const grp = document.createElement('div');
    grp.className = 'oms-vdrum-grp';
    grp.dataset.dialGroup = g.id;

    const tag = document.createElement('span');
    tag.className = 'oms-vdrum-grp-tag oms-fade-on-scrub';
    tag.textContent = g.label;

    const row = document.createElement('div');
    row.className = 'oms-vdrum-grp-row';
    for (const item of g.items) row.appendChild(item);

    grp.append(tag, row);
    rail.appendChild(grp);
    groupNodes.push({ id: g.id, label: g.label, el: grp });
  });

  const prevBtn = document.createElement('button');
  prevBtn.type = 'button';
  prevBtn.className = 'oms-edge-pill is-l is-off oms-fade-on-scrub';
  prevBtn.dataset.edgePrev = '';

  const nextBtn = document.createElement('button');
  nextBtn.type = 'button';
  nextBtn.className = 'oms-edge-pill is-r is-off oms-fade-on-scrub';
  nextBtn.dataset.edgeNext = '';

  wrap.append(rail, prevBtn, nextBtn);

  let disposed = false;
  let syncTimer: number | null = null;

  const syncEdges = () => {
    if (disposed) return;
    const maxScroll = Math.max(0, rail.scrollWidth - rail.clientWidth);
    wrap.classList.toggle('can-scroll-left', rail.scrollLeft > 8);
    wrap.classList.toggle('can-scroll-right', maxScroll > 8 && rail.scrollLeft < maxScroll - 8);

    if (maxScroll <= 8 || groupNodes.length <= 1) {
      prevBtn.classList.add('is-off');
      nextBtn.classList.add('is-off');
      return;
    }

    const railLeft = rail.offsetLeft;
    const viewLeft = rail.scrollLeft;
    const viewRight = viewLeft + rail.clientWidth;
    const probe = viewLeft + 44;

    let activeIdx = 0;
    const metrics = groupNodes.map((g) => {
      const left = g.el.offsetLeft - railLeft;
      return { left, right: left + g.el.offsetWidth };
    });

    if (viewLeft >= maxScroll - 8) {
      activeIdx = groupNodes.length - 1;
    } else {
      for (let i = 0; i < metrics.length; i++) {
        if (metrics[i].left <= probe) activeIdx = i;
      }
    }

    const prevIdx = viewLeft > 12 && activeIdx > 0 ? activeIdx - 1 : null;
    let nextIdx: number | null = null;
    if (viewLeft < maxScroll - 12) {
      for (let j = activeIdx + 1; j < metrics.length; j++) {
        if (metrics[j].right > viewRight + 8) {
          nextIdx = j;
          break;
        }
      }
      if (nextIdx === null && activeIdx < groupNodes.length - 1) {
        nextIdx = activeIdx + 1;
      }
    }

    if (prevIdx !== null) {
      prevBtn.textContent = `← ${groupNodes[prevIdx].label}`;
      prevBtn.dataset.edgeTarget = groupNodes[prevIdx].id;
      prevBtn.setAttribute('aria-label', `Jump to ${groupNodes[prevIdx].label}`);
      prevBtn.classList.remove('is-off');
    } else {
      prevBtn.classList.add('is-off');
      delete prevBtn.dataset.edgeTarget;
    }

    if (nextIdx !== null) {
      nextBtn.textContent = `${groupNodes[nextIdx].label} →`;
      nextBtn.dataset.edgeTarget = groupNodes[nextIdx].id;
      nextBtn.setAttribute('aria-label', `Jump to ${groupNodes[nextIdx].label}`);
      nextBtn.classList.remove('is-off');
    } else {
      nextBtn.classList.add('is-off');
      delete nextBtn.dataset.edgeTarget;
    }
  };

  const scrollToGroup = (groupId: string, instant = false) => {
    const idx = groupNodes.findIndex((g) => g.id === groupId);
    if (idx < 0) return;
    const node = groupNodes[idx].el;
    const left = idx === 0 ? 0 : Math.max(0, node.offsetLeft - rail.offsetLeft - 8);
    rail.scrollTo({ left, behavior: instant ? 'instant' : 'smooth' });
    syncEdges();
    if (syncTimer !== null) window.clearTimeout(syncTimer);
    syncTimer = window.setTimeout(() => {
      syncTimer = null;
      syncEdges();
    }, instant ? 40 : 360);
  };

  const onPillPointerDown = (e: PointerEvent) => {
    e.stopPropagation();
  };
  const onPrevClick = (e: MouseEvent) => {
    e.stopPropagation();
    const target = prevBtn.dataset.edgeTarget;
    if (!target) return;
    hapticTap();
    scrollToGroup(target, false);
  };
  const onNextClick = (e: MouseEvent) => {
    e.stopPropagation();
    const target = nextBtn.dataset.edgeTarget;
    if (!target) return;
    hapticTap();
    scrollToGroup(target, false);
  };

  let dragActive = false;
  let dragStartX = 0;
  let dragStartScroll = 0;

  const onPointerDown = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    const t = e.target as HTMLElement;
    if (t.closest('.oms-vdrum-track') || t.closest('.oms-edge-pill')) return;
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

  prevBtn.addEventListener('pointerdown', onPillPointerDown);
  nextBtn.addEventListener('pointerdown', onPillPointerDown);
  prevBtn.addEventListener('click', onPrevClick);
  nextBtn.addEventListener('click', onNextClick);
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
    scrollToGroup,
    dispose() {
      disposed = true;
      if (syncTimer !== null) window.clearTimeout(syncTimer);
      prevBtn.removeEventListener('pointerdown', onPillPointerDown);
      nextBtn.removeEventListener('pointerdown', onPillPointerDown);
      prevBtn.removeEventListener('click', onPrevClick);
      nextBtn.removeEventListener('click', onNextClick);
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

/**
 * Grouped vertical stack of horizontal barrel wheels for desktop with sticky
 * top/bottom Variant 1 Edge Jump Pills anchored to the enclosing .oms-panel-host.
 */
export function createGroupedWheelStack(groups: readonly DialGroupSpec[]): GroupedDialRailHandle {
  const wrap = document.createElement('div');
  wrap.className = 'oms-hwheel-stack-wrap';

  const topSticky = document.createElement('div');
  topSticky.className = 'oms-edge-sticky is-top oms-fade-on-scrub';
  const prevBtn = document.createElement('button');
  prevBtn.type = 'button';
  prevBtn.className = 'oms-edge-pill is-t is-off';
  prevBtn.dataset.edgePrev = '';
  topSticky.appendChild(prevBtn);

  const stack = document.createElement('div');
  stack.className = 'oms-hwheel-stack is-dense';

  const groupNodes: { id: string; label: string; el: HTMLElement }[] = [];
  groups.forEach((g, gi) => {
    const grp = document.createElement('div');
    grp.className = 'oms-hwheel-grp';
    grp.dataset.dialGroup = g.id;

    const lbl = document.createElement('div');
    lbl.className = `oms-hwheel-group-lbl oms-fade-on-scrub${gi === 0 ? ' is-first' : ''}`;
    lbl.textContent = g.label;
    grp.appendChild(lbl);

    for (const item of g.items) grp.appendChild(item);
    stack.appendChild(grp);
    groupNodes.push({ id: g.id, label: g.label, el: grp });
  });

  const botSticky = document.createElement('div');
  botSticky.className = 'oms-edge-sticky is-bottom oms-fade-on-scrub';
  const nextBtn = document.createElement('button');
  nextBtn.type = 'button';
  nextBtn.className = 'oms-edge-pill is-b is-off';
  nextBtn.dataset.edgeNext = '';
  botSticky.appendChild(nextBtn);

  wrap.append(topSticky, stack, botSticky);

  let disposed = false;
  let scroller: HTMLElement | null = null;
  let ro: ResizeObserver | null = null;
  let syncTimer: number | null = null;

  const getGroupMetrics = (host: HTMLElement) => {
    const hostRect = host.getBoundingClientRect();
    const st = host.scrollTop;
    return groupNodes.map((g) => {
      const r = g.el.getBoundingClientRect();
      const relTop = r.top - hostRect.top + st;
      return { relTop, relBottom: relTop + r.height };
    });
  };

  const syncEdges = () => {
    if (disposed) return;
    if (!scroller || !scroller.isConnected) {
      prevBtn.classList.add('is-off');
      nextBtn.classList.add('is-off');
      return;
    }
    const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
    if (maxScroll <= 10 || groupNodes.length <= 1) {
      prevBtn.classList.add('is-off');
      nextBtn.classList.add('is-off');
      return;
    }

    const st = scroller.scrollTop;
    const viewBottom = st + scroller.clientHeight;
    const probe = st + 44;
    const metrics = getGroupMetrics(scroller);

    let activeIdx = 0;
    if (st >= maxScroll - 8) {
      activeIdx = groupNodes.length - 1;
    } else {
      for (let i = 0; i < metrics.length; i++) {
        if (metrics[i].relTop <= probe) activeIdx = i;
      }
    }

    const prevIdx = st > 16 && activeIdx > 0 ? activeIdx - 1 : null;
    let nextIdx: number | null = null;
    if (st < maxScroll - 16) {
      for (let j = activeIdx + 1; j < metrics.length; j++) {
        if (metrics[j].relBottom > viewBottom + 8) {
          nextIdx = j;
          break;
        }
      }
      if (nextIdx === null && activeIdx < groupNodes.length - 1) {
        nextIdx = activeIdx + 1;
      }
    }

    if (prevIdx !== null) {
      prevBtn.textContent = `${groupNodes[prevIdx].label} ↑`;
      prevBtn.dataset.edgeTarget = groupNodes[prevIdx].id;
      prevBtn.setAttribute('aria-label', `Jump to ${groupNodes[prevIdx].label}`);
      prevBtn.classList.remove('is-off');
    } else {
      prevBtn.classList.add('is-off');
      delete prevBtn.dataset.edgeTarget;
    }

    if (nextIdx !== null) {
      nextBtn.textContent = `${groupNodes[nextIdx].label} ↓`;
      nextBtn.dataset.edgeTarget = groupNodes[nextIdx].id;
      nextBtn.setAttribute('aria-label', `Jump to ${groupNodes[nextIdx].label}`);
      nextBtn.classList.remove('is-off');
    } else {
      nextBtn.classList.add('is-off');
      delete nextBtn.dataset.edgeTarget;
    }
  };

  const attachScroller = () => {
    if (disposed || scroller) return;
    const host = wrap.closest<HTMLElement>('.oms-panel-host');
    if (!host) return;
    scroller = host;
    scroller.addEventListener('scroll', syncEdges, { passive: true });
    ro = typeof ResizeObserver === 'function' ? new ResizeObserver(syncEdges) : null;
    ro?.observe(scroller);
    ro?.observe(wrap);
    syncEdges();
  };

  const scrollToGroup = (groupId: string, instant = false) => {
    attachScroller();
    if (!scroller) return;
    const idx = groupNodes.findIndex((g) => g.id === groupId);
    if (idx < 0) return;
    const metrics = getGroupMetrics(scroller);
    const targetTop = idx === 0 ? 0 : Math.max(0, metrics[idx].relTop - 6);
    scroller.scrollTo({ top: targetTop, behavior: instant ? 'instant' : 'smooth' });
    syncEdges();
    if (syncTimer !== null) window.clearTimeout(syncTimer);
    syncTimer = window.setTimeout(() => {
      syncTimer = null;
      syncEdges();
    }, instant ? 40 : 380);
  };

  const onPrevClick = (e: MouseEvent) => {
    e.stopPropagation();
    const target = prevBtn.dataset.edgeTarget;
    if (!target) return;
    hapticTap();
    scrollToGroup(target, false);
  };
  const onNextClick = (e: MouseEvent) => {
    e.stopPropagation();
    const target = nextBtn.dataset.edgeTarget;
    if (!target) return;
    hapticTap();
    scrollToGroup(target, false);
  };

  prevBtn.addEventListener('click', onPrevClick);
  nextBtn.addEventListener('click', onNextClick);
  window.addEventListener('resize', syncEdges);

  requestAnimationFrame(() => {
    attachScroller();
    syncEdges();
  });

  return {
    wrap,
    rail: stack,
    scrollToGroup,
    dispose() {
      disposed = true;
      if (syncTimer !== null) window.clearTimeout(syncTimer);
      prevBtn.removeEventListener('click', onPrevClick);
      nextBtn.removeEventListener('click', onNextClick);
      scroller?.removeEventListener('scroll', syncEdges);
      window.removeEventListener('resize', syncEdges);
      ro?.disconnect();
    },
  };
}


