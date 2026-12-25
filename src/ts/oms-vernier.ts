/**
 * Slim tactile Fuji-style vernier dial + borderless single-line ParamStrip.
 *
 * Drives existing WebGL2 DOM sliders (`#sl-*`) directly with zero extra pixel
 * math or canvas readbacks, and toggles `document.documentElement.dataset.scrubbing`
 * during active drags so UI chrome fades cleanly out of the way.
 */

export interface OmsParamSpec {
  readonly key: string;
  readonly label: string;
  readonly sliderId: string;
  readonly toggleId?: string;
  readonly fieldsId?: string;
  readonly toggleDriven?: boolean;
  readonly siblingSliderIds?: readonly string[];
  readonly defaultValue?: number;
  readonly unit?: string;
  readonly step?: number;
  readonly min?: number;
  readonly max?: number;
  readonly spectrum?: string;
  readonly onInput?: (value: number) => void;
  readonly formatValue?: (value: number) => string;
}

export interface OmsVernierController {
  readonly el: HTMLElement;
  setSpec: (spec: OmsParamSpec) => void;
  sync: () => void;
}

export interface OmsParamStripController {
  readonly el: HTMLElement;
  setParams: (params: readonly OmsParamSpec[], activeKey: string) => void;
  sync: (activeKey?: string) => void;
}

let scrubActiveCount = 0;

export function setGlobalScrubbing(active: boolean): void {
  if (active) {
    scrubActiveCount++;
    document.documentElement.dataset.scrubbing = 'true';
  } else {
    scrubActiveCount = Math.max(0, scrubActiveCount - 1);
    if (scrubActiveCount === 0) {
      delete document.documentElement.dataset.scrubbing;
    }
  }
}

export function clearGlobalScrubbing(): void {
  scrubActiveCount = 0;
  delete document.documentElement.dataset.scrubbing;
}

let globalScrubInstalled = false;
export function installGlobalScrubFade(): void {
  if (globalScrubInstalled) return;
  globalScrubInstalled = true;

  let draggingSlider = false;
  document.addEventListener(
    'pointerdown',
    (e) => {
      const target = e.target as HTMLElement | null;
      if (target?.classList.contains('fx-slider')) {
        draggingSlider = true;
        setGlobalScrubbing(true);
      }
    },
    { passive: true },
  );

  const end = () => {
    if (!draggingSlider) return;
    draggingSlider = false;
    setGlobalScrubbing(false);
  };
  window.addEventListener('pointerup', end, { passive: true });
  window.addEventListener('pointercancel', end, { passive: true });
  window.addEventListener('blur', clearGlobalScrubbing, { passive: true });
}

function isStageEnabled(spec: OmsParamSpec): boolean {
  if (!spec.toggleId) return true;
  const tg = document.getElementById(spec.toggleId);
  return tg ? tg.classList.contains('on') : true;
}

function readSliderBounds(spec: OmsParamSpec): {
  min: number;
  max: number;
  step: number;
  val: number;
  def: number;
} {
  const el = document.getElementById(spec.sliderId) as HTMLInputElement | null;
  const min = spec.min ?? (el ? parseFloat(el.min) || 0 : -100);
  const max = spec.max ?? (el ? parseFloat(el.max) || 100 : 100);
  const step = spec.step ?? (el && el.step ? parseFloat(el.step) || 1 : 1);
  const def = spec.toggleDriven ? 0 : (spec.defaultValue ?? (el ? parseFloat(el.defaultValue) || 0 : 0));
  const rawVal = el ? parseFloat(el.value) || 0 : def;
  const val = spec.toggleDriven && !isStageEnabled(spec) ? 0 : rawVal;
  return { min, max, step, val, def };
}

function ensureStageEnabled(spec: OmsParamSpec): void {
  if (!spec.toggleId) return;
  const tg = document.getElementById(spec.toggleId);
  if (tg && !tg.classList.contains('on')) {
    tg.classList.add('on');
    const ff = spec.fieldsId ? document.getElementById(spec.fieldsId) : null;
    if (ff) {
      ff.style.display = '';
      ff.classList.remove('ff-off');
    }
  }
}

function disableStageIfIdle(spec: OmsParamSpec): void {
  if (!spec.toggleId) return;
  if (spec.siblingSliderIds?.length) {
    const anyActive = spec.siblingSliderIds.some((id) => {
      const sib = document.getElementById(id) as HTMLInputElement | null;
      return sib ? (parseFloat(sib.value) || 0) > 0 : false;
    });
    if (anyActive) return;
  }
  const tg = document.getElementById(spec.toggleId);
  if (tg && tg.classList.contains('on')) {
    tg.classList.remove('on');
    const ff = spec.fieldsId ? document.getElementById(spec.fieldsId) : null;
    if (ff) ff.classList.add('ff-off');
  }
}

export function formatParamValue(spec: OmsParamSpec, val: number): string {
  if (spec.formatValue) return spec.formatValue(val);
  const rounded = Math.abs(spec.step ?? 1) < 1 ? val.toFixed(1) : String(Math.round(val));
  const prefix = (spec.min ?? -100) < 0 && val > 0 ? '+' : '';
  return `${prefix}${rounded}${spec.unit ?? ''}`;
}

export function writeSliderValue(spec: OmsParamSpec, rawVal: number, commit = false): number {
  const { min, max, step } = readSliderBounds(spec);
  const clamped = Math.max(min, Math.min(max, rawVal));
  const snapped = Math.round(clamped / step) * step;
  const finalVal = Math.abs(step) < 1 ? Number(snapped.toFixed(2)) : Math.round(snapped);

  const el = document.getElementById(spec.sliderId) as HTMLInputElement | null;
  if (el) {
    el.value = String(finalVal);
  }

  if (spec.toggleDriven && spec.toggleId) {
    if (finalVal > 0) ensureStageEnabled(spec);
    else disableStageIfIdle(spec);
  } else if (finalVal !== (spec.defaultValue ?? 0) || commit) {
    ensureStageEnabled(spec);
  }

  if (el) {
    if (spec.onInput) {
      spec.onInput(finalVal);
    } else {
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }
    if (commit) {
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }
  } else if (spec.onInput) {
    spec.onInput(finalVal);
  }

  const w = window as unknown as {
    fxUpdate?: () => void;
    fxPaintSlider?: (input: HTMLInputElement) => void;
    fxHistoryPush?: () => void;
  };
  if (el && typeof w.fxPaintSlider === 'function') {
    w.fxPaintSlider(el);
  }
  if (!spec.onInput && !el && typeof w.fxUpdate === 'function') {
    w.fxUpdate();
  }
  if (commit && typeof w.fxHistoryPush === 'function') {
    w.fxHistoryPush();
  }
  return finalVal;
}

export function createParamStrip(
  initialParams: readonly OmsParamSpec[],
  initialActiveKey: string,
  onSelect: (key: string) => void,
): OmsParamStripController {
  const el = document.createElement('div');
  el.className = 'oms-param-strip oms-fade-on-scrub';
  el.setAttribute('role', 'tablist');

  let params = initialParams;
  let activeKey = initialActiveKey;

  const render = () => {
    el.innerHTML = '';
    for (const p of params) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'oms-param-btn';
      btn.dataset.paramKey = p.key;
      btn.setAttribute('role', 'tab');

      const lb = document.createElement('span');
      lb.className = 'oms-param-label';
      lb.textContent = p.label;
      btn.appendChild(lb);

      const valSpan = document.createElement('span');
      valSpan.className = 'oms-param-val tabular-nums';
      btn.appendChild(valSpan);

      const dot = document.createElement('span');
      dot.className = 'oms-param-dot';
      dot.setAttribute('aria-hidden', 'true');
      btn.appendChild(dot);

      btn.addEventListener('click', () => {
        activeKey = p.key;
        sync(activeKey);
        onSelect(p.key);
        btn.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
      });

      el.appendChild(btn);
    }
    sync(activeKey);
  };

  const sync = (nextActive?: string) => {
    if (nextActive !== undefined) activeKey = nextActive;
    el.querySelectorAll<HTMLButtonElement>('.oms-param-btn').forEach((btn) => {
      const key = btn.dataset.paramKey ?? '';
      const spec = params.find((p) => p.key === key);
      if (!spec) return;
      const isOn = key === activeKey;
      const { val, def } = readSliderBounds(spec);
      const isMod = Math.abs(val - def) > (spec.step ?? 1) * 0.1;

      btn.classList.toggle('is-active', isOn);
      btn.classList.toggle('is-mod', isMod);
      btn.setAttribute('aria-selected', String(isOn));

      const valSpan = btn.querySelector('.oms-param-val');
      if (valSpan) {
        valSpan.textContent = isMod ? formatParamValue(spec, val) : '';
      }
    });
  };

  const setParams = (nextParams: readonly OmsParamSpec[], nextActive: string) => {
    params = nextParams;
    activeKey = nextActive;
    render();
  };

  render();
  return { el, setParams, sync };
}

export function createVernierDial(
  initialSpec: OmsParamSpec,
  opts?: { compact?: boolean; onValueChange?: (val: number) => void },
): OmsVernierController {
  let spec = initialSpec;

  const el = document.createElement('div');
  el.className = `oms-vernier${opts?.compact ? ' is-compact' : ''}`;
  el.tabIndex = 0;
  el.setAttribute('role', 'slider');

  const meta = document.createElement('div');
  meta.className = 'oms-vernier-meta';

  const labelEl = document.createElement('span');
  labelEl.className = 'oms-vernier-label';
  meta.appendChild(labelEl);

  const valBtn = document.createElement('button');
  valBtn.type = 'button';
  valBtn.className = 'oms-vernier-val tabular-nums';
  valBtn.title = 'Double-tap dial to reset';
  meta.appendChild(valBtn);

  const track = document.createElement('div');
  track.className = 'oms-vernier-track';

  const spectrumEl = document.createElement('div');
  spectrumEl.className = 'oms-vernier-spectrum';
  track.appendChild(spectrumEl);

  const ruler = document.createElement('div');
  ruler.className = 'oms-vernier-ruler';
  // Build 41 fine/major ticks once; shift ruler via GPU-friendly translateX.
  for (let i = 0; i < 41; i++) {
    const tick = document.createElement('i');
    tick.className = i % 5 === 0 ? 'is-major' : '';
    ruler.appendChild(tick);
  }
  track.appendChild(ruler);

  const needle = document.createElement('span');
  needle.className = 'oms-vernier-needle';
  needle.setAttribute('aria-hidden', 'true');
  track.appendChild(needle);

  el.appendChild(meta);
  el.appendChild(track);

  const sync = () => {
    const { min, max, val, def } = readSliderBounds(spec);
    const span = max - min || 1;
    const norm = Math.max(0, Math.min(1, (val - min) / span));
    const isMod = Math.abs(val - def) > (spec.step ?? 1) * 0.1;

    labelEl.textContent = spec.label;
    valBtn.textContent = formatParamValue(spec, val);
    el.classList.toggle('is-mod', isMod);

    el.setAttribute('aria-label', spec.label);
    el.setAttribute('aria-valuemin', String(min));
    el.setAttribute('aria-valuemax', String(max));
    el.setAttribute('aria-valuenow', String(val));

    // GPU-composited ruler shift (±40% around center).
    const offsetPct = (0.5 - norm) * 80;
    ruler.style.transform = `translate3d(${offsetPct}%, 0, 0)`;

    if (spec.spectrum) {
      spectrumEl.style.background = spec.spectrum;
      spectrumEl.hidden = false;
    } else {
      spectrumEl.hidden = true;
    }
  };

  let dragging = false;
  let startX = 0;
  let startVal = 0;
  let lastTap = 0;

  const resetToDefault = () => {
    const { def } = readSliderBounds(spec);
    const updated = writeSliderValue(spec, def, true);
    sync();
    opts?.onValueChange?.(updated);
  };

  track.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const now = Date.now();
    if (now - lastTap < 280) {
      lastTap = 0;
      resetToDefault();
      return;
    }
    lastTap = now;

    dragging = true;
    startX = e.clientX;
    startVal = readSliderBounds(spec).val;
    el.classList.add('is-dragging');
    setGlobalScrubbing(true);
    try {
      track.setPointerCapture(e.pointerId);
    } catch {
      // ignore synthetic events
    }
  });

  track.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const { min, max } = readSliderBounds(spec);
    const span = max - min || 1;
    const width = Math.max(180, track.clientWidth || 260);
    const delta = ((e.clientX - startX) / width) * span;
    const updated = writeSliderValue(spec, startVal + delta, false);
    sync();
    opts?.onValueChange?.(updated);
  });

  const finishDrag = (e?: PointerEvent) => {
    if (!dragging) return;
    dragging = false;
    el.classList.remove('is-dragging');
    setGlobalScrubbing(false);
    if (e) {
      try {
        track.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    }
    const { val } = readSliderBounds(spec);
    writeSliderValue(spec, val, true);
    sync();
    opts?.onValueChange?.(val);
  };

  track.addEventListener('pointerup', finishDrag);
  track.addEventListener('pointercancel', finishDrag);
  track.addEventListener('dblclick', resetToDefault);

  valBtn.addEventListener('click', () => {
    const vl = document.getElementById(spec.sliderId.replace(/^sl-/, 'vl-'));
    if (vl && document.body.classList.contains('mobile-fx')) {
      vl.click();
      return;
    }
    resetToDefault();
  });

  el.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const { val, step } = readSliderBounds(spec);
      const dir = e.deltaY < 0 || e.deltaX > 0 ? 1 : -1;
      const mult = e.shiftKey ? 5 : 1;
      const updated = writeSliderValue(spec, val + dir * step * mult, true);
      sync();
      opts?.onValueChange?.(updated);
    },
    { passive: false },
  );

  el.addEventListener('keydown', (e) => {
    const { val, step } = readSliderBounds(spec);
    let next: number | null = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') next = val + step * (e.shiftKey ? 5 : 1);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') next = val - step * (e.shiftKey ? 5 : 1);
    else if (e.key === 'Home') next = readSliderBounds(spec).min;
    else if (e.key === 'End') next = readSliderBounds(spec).max;
    else if (e.key === '0' || e.key === 'Backspace') next = readSliderBounds(spec).def;
    if (next === null) return;
    e.preventDefault();
    const updated = writeSliderValue(spec, next, true);
    sync();
    opts?.onValueChange?.(updated);
  });

  sync();

  return {
    el,
    setSpec(nextSpec: OmsParamSpec) {
      spec = nextSpec;
      sync();
    },
    sync,
  };
}
