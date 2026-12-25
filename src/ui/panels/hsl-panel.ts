import { HSL_CHANNELS, clamp, createDefaultHsl, createDefaultPointColor, hslToHex } from '../../engine/edit-math.ts';
import type { EditState, HslChannelId } from '../../engine/types.ts';
import { ICONS } from '../icons.ts';
import { createParamStrip } from '../param-strip.ts';
import { createVernier, formatSigned } from '../vernier.ts';

type HslParamKey = 'hue' | 'sat' | 'lum' | 'range';

/**
 * Unified single-card HSL + Point Color editor matching reference Screenshot 13.10.28.
 * Combines 60-bar live hue histogram, drag-to-pick target hue, Eyedropper, Reset,
 * 8 aligned color swatches, single-line ParamStrip, and slim Fuji vernier dial.
 */
export function createHslPanel(
  getEdits: () => EditState,
  getHistogram60: () => number[],
  getPickingState: () => boolean,
  onTogglePick: () => void,
  onPatch: (patch: Partial<EditState>, coarse?: boolean) => void,
  onCancel: () => void,
  onDone: () => void,
): { el: HTMLElement; syncFromSample: () => void } {
  const el = document.createElement('div');
  el.className = 'oms-subsheet oms-hsl-panel';

  let mode: 'band' | 'point' = getEdits().pointColor.active ? 'point' : 'band';
  let activeBand: HslChannelId = 'orange';
  let activeKey: HslParamKey = 'sat';

  const card = document.createElement('div');
  card.className = 'oms-hsl-card oms-fade-on-scrub';

  const topRow = document.createElement('div');
  topRow.className = 'oms-hsl-top';

  const specBox = document.createElement('div');
  specBox.className = 'oms-hsl-spectrum';

  const readout = document.createElement('div');
  readout.className = 'oms-hsl-readout tabular-nums';
  const rdSwatch = document.createElement('i');
  rdSwatch.className = 'oms-hsl-rd-swatch';
  const rdText = document.createElement('span');
  readout.append(rdSwatch, rdText);

  const marker = document.createElement('span');
  marker.className = 'oms-hsl-marker';

  const barsWrap = document.createElement('div');
  barsWrap.className = 'oms-hsl-bars';
  const barEls: HTMLSpanElement[] = [];
  for (let i = 0; i < 60; i++) {
    const b = document.createElement('span');
    b.className = 'oms-hsl-bar';
    const hue = (i / 60) * 360;
    b.style.background = `hsl(${hue}, 72%, 58%)`;
    barsWrap.appendChild(b);
    barEls.push(b);
  }

  specBox.append(readout, barsWrap, marker);

  const sideActions = document.createElement('div');
  sideActions.className = 'oms-hsl-side';

  const eyeBtn = document.createElement('button');
  eyeBtn.type = 'button';
  eyeBtn.className = 'oms-hsl-tool-btn';
  eyeBtn.setAttribute('aria-label', 'Pick color from photo');
  eyeBtn.innerHTML = ICONS.pipette;
  eyeBtn.addEventListener('click', () => {
    mode = 'point';
    onTogglePick();
    eyeBtn.classList.toggle('is-on', getPickingState());
  });

  const resetBtn = document.createElement('button');
  resetBtn.type = 'button';
  resetBtn.className = 'oms-hsl-tool-btn';
  resetBtn.setAttribute('aria-label', 'Reset selected color');
  resetBtn.innerHTML = ICONS.reset;
  resetBtn.addEventListener('click', () => {
    const e = getEdits();
    if (mode === 'point') {
      onPatch({ pointColor: createDefaultPointColor() }, false);
      mode = 'band';
    } else {
      onPatch({ hsl: { ...e.hsl, [activeBand]: { hue: 0, saturation: 0, luminance: 0 } } }, false);
    }
    syncAll();
  });

  sideActions.append(eyeBtn, resetBtn);
  topRow.append(specBox, sideActions);

  const swatchRow = document.createElement('div');
  swatchRow.className = 'oms-hsl-swatches';
  const swatchBtns = new Map<HslChannelId, HTMLButtonElement>();
  for (const ch of HSL_CHANNELS) {
    const sb = document.createElement('button');
    sb.type = 'button';
    sb.className = 'oms-hsl-swatch';
    sb.dataset.band = ch.id;
    sb.style.setProperty('--sw', ch.hex);
    sb.setAttribute('aria-label', ch.label);
    sb.addEventListener('click', () => {
      mode = 'band';
      activeBand = ch.id;
      if (activeKey === 'range') activeKey = 'sat';
      if (getPickingState()) onTogglePick();
      syncAll();
    });
    swatchRow.appendChild(sb);
    swatchBtns.set(ch.id, sb);
  }

  card.append(topRow, swatchRow);

  const readVal = (k: HslParamKey): number => {
    const e = getEdits();
    if (mode === 'point') {
      if (k === 'hue') return e.pointColor.hueShift;
      if (k === 'sat') return e.pointColor.satShift;
      if (k === 'lum') return e.pointColor.lumShift;
      return e.pointColor.range;
    }
    const ch = e.hsl[activeBand];
    if (k === 'hue') return ch.hue;
    if (k === 'sat') return ch.saturation;
    if (k === 'lum') return ch.luminance;
    return 30;
  };

  const writeVal = (k: HslParamKey, val: number, coarse: boolean) => {
    const e = getEdits();
    if (mode === 'point') {
      const pc = { ...e.pointColor, active: true };
      if (k === 'hue') pc.hueShift = val;
      else if (k === 'sat') pc.satShift = val;
      else if (k === 'lum') pc.lumShift = val;
      else pc.range = val;
      onPatch({ pointColor: pc }, coarse);
    } else {
      const cur = e.hsl[activeBand];
      const next = {
        hue: k === 'hue' ? val : cur.hue,
        saturation: k === 'sat' ? val : cur.saturation,
        luminance: k === 'lum' ? val : cur.luminance,
      };
      onPatch({ hsl: { ...e.hsl, [activeBand]: next } }, coarse);
    }
  };

  const cfgFor = (k: HslParamKey) => {
    if (k === 'hue') return { min: -50, max: 50, def: 0, fmt: (v: number) => formatSigned(v) };
    if (k === 'range') return { min: 12, max: 60, def: 30, fmt: (v: number) => `${Math.round(v)}°` };
    return { min: -100, max: 100, def: 0, fmt: (v: number) => formatSigned(v) };
  };

  const strip = createParamStrip(
    (['hue', 'sat', 'lum', 'range'] as HslParamKey[]).map((k) => ({
      key: k,
      label: k === 'hue' ? 'Hue' : k === 'sat' ? 'Sat' : k === 'lum' ? 'Lum' : 'Range',
      isModified: () => {
        if (k === 'range') return mode === 'point' && readVal('range') !== 30;
        return Math.abs(readVal(k)) > 0.4;
      },
      displayValue: () => cfgFor(k).fmt(readVal(k)),
    })),
    activeKey,
    (nextKey) => {
      const k = nextKey as HslParamKey;
      if (k === 'range' && mode !== 'point') {
        const ch = HSL_CHANNELS.find((c) => c.id === activeBand)!;
        mode = 'point';
        onPatch({
          pointColor: {
            ...getEdits().pointColor,
            active: true,
            targetHue: ch.hueDeg,
            hex: ch.hex,
          },
        }, false);
      }
      activeKey = k;
      syncAll();
    },
  );

  const dial = createVernier({
    ...cfgFor(activeKey),
    value: readVal(activeKey),
    onInput: (val) => {
      writeVal(activeKey, val, true);
      syncReadout();
      strip.sync(activeKey);
    },
    onCommit: (val) => {
      writeVal(activeKey, val, false);
      syncReadout();
      strip.sync(activeKey);
    },
  });

  // Drag on 60-bar spectrum picks target Point Color hue
  let draggingSpec = false;
  const pickSpectrumHue = (e: PointerEvent) => {
    const r = specBox.getBoundingClientRect();
    const frac = clamp((e.clientX - r.left) / r.width, 0, 1);
    const hueDeg = Math.round(frac * 359);
    const hex = hslToHex(hueDeg, 0.72, 0.56);
    mode = 'point';
    onPatch({
      pointColor: { ...getEdits().pointColor, active: true, targetHue: hueDeg, targetSat: 0.55, hex },
    }, true);
    syncAll();
  };
  specBox.addEventListener('pointerdown', (e) => {
    draggingSpec = true;
    specBox.setPointerCapture(e.pointerId);
    pickSpectrumHue(e);
  });
  specBox.addEventListener('pointermove', (e) => {
    if (draggingSpec) pickSpectrumHue(e);
  });
  specBox.addEventListener('pointerup', () => (draggingSpec = false));
  specBox.addEventListener('pointercancel', () => (draggingSpec = false));

  const syncReadout = () => {
    const e = getEdits();
    const ch = HSL_CHANNELS.find((c) => c.id === activeBand)!;
    const baseHue = mode === 'point' ? e.pointColor.targetHue : ch.hueDeg;
    const shiftHue = mode === 'point' ? e.pointColor.hueShift : e.hsl[activeBand].hue;
    const targetHue = ((Math.round(baseHue + shiftHue * 0.9) % 360) + 360) % 360;
    rdSwatch.style.background = mode === 'point' ? e.pointColor.hex : ch.hex;
    rdText.textContent = `${Math.round(baseHue)}° → ${targetHue}°`;
    marker.style.left = `${(baseHue / 360) * 100}%`;

    const hist = getHistogram60();
    for (let i = 0; i < 60; i++) {
      const pct = Math.max(10, Math.round((hist[i] ?? 0.2) * 100));
      barEls[i].style.height = `${pct}%`;
    }
    eyeBtn.classList.toggle('is-on', getPickingState());
  };

  const syncAll = () => {
    const e = getEdits();
    for (const ch of HSL_CHANNELS) {
      const btn = swatchBtns.get(ch.id)!;
      const v = e.hsl[ch.id];
      const mod = !!(v.hue || v.saturation || v.luminance);
      btn.classList.toggle('is-active', mode === 'band' && ch.id === activeBand);
      btn.classList.toggle('is-mod', mod);
    }
    const cfg = cfgFor(activeKey);
    dial.updateConfig({
      min: cfg.min,
      max: cfg.max,
      step: 1,
      defaultValue: cfg.def,
      value: readVal(activeKey),
      format: cfg.fmt,
    });
    strip.sync(activeKey);
    syncReadout();
  };

  const footer = document.createElement('div');
  footer.className = 'oms-sub-footer oms-fade-on-scrub';
  footer.innerHTML = `
    <button type="button" class="oms-foot-cancel" data-cancel>${ICONS.x} Cancel</button>
    <span class="oms-foot-center">
      <span class="oms-foot-title">HSL</span>
      <button type="button" class="oms-foot-reset" data-reset-all aria-label="Reset all HSL">${ICONS.reset}</button>
    </span>
    <button type="button" class="oms-foot-done" data-done>${ICONS.check} Done</button>`;

  footer.querySelector('[data-cancel]')?.addEventListener('click', onCancel);
  footer.querySelector('[data-done]')?.addEventListener('click', onDone);
  footer.querySelector('[data-reset-all]')?.addEventListener('click', () => {
    mode = 'band';
    onPatch({ hsl: createDefaultHsl(), pointColor: createDefaultPointColor() }, false);
    syncAll();
  });

  el.append(card, strip.el, dial.el, footer);
  syncAll();

  return {
    el,
    syncFromSample() {
      mode = 'point';
      syncAll();
    },
  };
}
