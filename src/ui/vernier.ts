import { clamp } from '../engine/edit-math.ts';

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
  if (Math.abs(val) < (decimals > 0 ? 0.005 : 0.5)) return decimals > 0 ? `0.${'0'.repeat(decimals)}` : '0';
  return val > 0 ? `+${fixed}` : fixed;
}

/**
 * Slim recessed Fuji-style numbered vernier dial with scrub-fade integration.
 * Dragging horizontally shifts the tick ruler while activating `data-scrubbing="true"`
 * on `document.documentElement` so surrounding chrome fades out unobtrusively.
 */
export function createVernier(initial: VernierOptions): VernierHandle {
  let opts: VernierOptions = { ...initial };
  let current = clamp(opts.value, opts.min, opts.max);
  let dragging = false;
  let startX = 0;
  let startVal = current;
  let lastTap = 0;

  const el = document.createElement('div');
  el.className = `oms-vernier${opts.compact ? ' is-compact' : ''}`;
  el.setAttribute('role', 'slider');
  el.tabIndex = 0;

  const viewport = document.createElement('div');
  viewport.className = 'oms-vernier-viewport';

  const ruler = document.createElement('div');
  ruler.className = 'oms-vernier-ruler';

  const spectrumEl = document.createElement('div');
  spectrumEl.className = 'oms-vernier-spectrum';

  const insetLabel = document.createElement('div');
  insetLabel.className = 'oms-vernier-inset-label';

  const center = document.createElement('div');
  center.className = 'oms-vernier-center';
  center.innerHTML = '<span class="oms-vt-cap is-top"></span><span class="oms-vt-cap is-bot"></span>';

  const valBadge = document.createElement('span');
  valBadge.className = 'oms-vernier-val tabular-nums';

  viewport.append(ruler, spectrumEl, insetLabel, center, valBadge);
  el.appendChild(viewport);

  const PX_PER_RANGE = 320;
  const MAJOR_DIVS = 10;
  const MINOR_PER_MAJOR = 4;

  const buildTicks = () => {
    ruler.innerHTML = '';
    const span = opts.max - opts.min || 1;
    const totalSub = MAJOR_DIVS * MINOR_PER_MAJOR;
    for (let i = 0; i <= totalSub; i++) {
      const frac = i / totalSub;
      const isMajor = i % MINOR_PER_MAJOR === 0;
      const t = document.createElement('span');
      t.className = `oms-vt${isMajor ? ' is-major' : ''}`;
      t.style.left = `${frac * PX_PER_RANGE}px`;
      if (isMajor) {
        const raw = opts.min + frac * span;
        const num = document.createElement('em');
        num.className = 'oms-vt-num tabular-nums';
        num.textContent = span <= 6 ? raw.toFixed(1).replace(/\.0$/, '') : String(Math.round(raw));
        t.appendChild(num);
      }
      ruler.appendChild(t);
    }
    ruler.style.width = `${PX_PER_RANGE}px`;
    spectrumEl.hidden = !opts.spectrum;
    spectrumEl.dataset.spec = opts.spectrum || '';
    insetLabel.textContent = opts.label || '';
    insetLabel.hidden = !opts.label;
    el.setAttribute('aria-label', opts.label || 'Adjustment');
    el.setAttribute('aria-valuemin', String(opts.min));
    el.setAttribute('aria-valuemax', String(opts.max));
  };

  const renderPos = () => {
    const span = opts.max - opts.min || 1;
    const norm = clamp((current - opts.min) / span, 0, 1);
    const offset = norm * PX_PER_RANGE;
    ruler.style.transform = `translate3d(calc(50% - ${offset}px), 0, 0)`;
    valBadge.textContent = opts.format ? opts.format(current) : String(Math.round(current));
    el.setAttribute('aria-valuenow', String(current));
    el.classList.toggle('is-modified', Math.abs(current - (opts.defaultValue ?? 0)) > (opts.step ?? 1) * 0.4);
  };

  const snapStep = (v: number) => {
    const s = opts.step ?? 1;
    return clamp(Math.round(v / s) * s, opts.min, opts.max);
  };

  const setScrubbing = (on: boolean) => {
    if (on) document.documentElement.dataset.scrubbing = 'true';
    else delete document.documentElement.dataset.scrubbing;
  };

  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const now = Date.now();
    if (now - lastTap < 280) {
      current = clamp(opts.defaultValue ?? 0, opts.min, opts.max);
      renderPos();
      opts.onInput(current);
      opts.onCommit?.(current);
      lastTap = 0;
      return;
    }
    lastTap = now;
    dragging = true;
    startX = e.clientX;
    startVal = current;
    setScrubbing(true);
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    e.preventDefault();
  });

  el.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const dx = e.clientX - startX;
    const span = opts.max - opts.min || 1;
    const next = snapStep(startVal - (dx / PX_PER_RANGE) * span);
    if (next !== current) {
      current = next;
      renderPos();
      opts.onInput(current);
    }
  });

  const endDrag = () => {
    if (!dragging) return;
    dragging = false;
    setScrubbing(false);
    opts.onCommit?.(current);
  };

  el.addEventListener('pointerup', endDrag);
  el.addEventListener('pointercancel', endDrag);

  el.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const s = opts.step ?? 1;
      const dir = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      const next = snapStep(current + (dir > 0 ? s : -s));
      if (next !== current) {
        current = next;
        renderPos();
        opts.onInput(current);
        opts.onCommit?.(current);
      }
    },
    { passive: false },
  );

  el.addEventListener('keydown', (e) => {
    const s = (opts.step ?? 1) * (e.shiftKey ? 5 : 1);
    let next = current;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') next = snapStep(current + s);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') next = snapStep(current - s);
    else if (e.key === 'Home') next = opts.min;
    else if (e.key === 'End') next = opts.max;
    else if (e.key === '0') next = clamp(opts.defaultValue ?? 0, opts.min, opts.max);
    else return;
    e.preventDefault();
    current = next;
    renderPos();
    opts.onInput(current);
    opts.onCommit?.(current);
  });

  buildTicks();
  renderPos();

  return {
    el,
    setValue(val: number) {
      current = clamp(val, opts.min, opts.max);
      renderPos();
    },
    updateConfig(patch: Partial<VernierOptions>) {
      opts = { ...opts, ...patch };
      current = clamp(patch.value ?? current, opts.min, opts.max);
      buildTicks();
      renderPos();
    },
  };
}
