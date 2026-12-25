import {
  HSL_CHANNELS,
  angularHueDistance,
  clamp,
  createDefaultHsl,
  createDefaultPointColor,
  hslToHex,
  isHslModified,
} from '../../engine/edit-math.ts';
import type { EditState, HslChannelId } from '../../engine/types.ts';
import { ICONS } from '../icons.ts';
import { createVernier, formatSigned } from '../vernier.ts';

type HslParamKey = 'hue' | 'sat' | 'lum' | 'range';

const CHANNEL_HALF_WIDTH: Record<HslChannelId, number> = {
  red: 22,
  orange: 18,
  yellow: 24,
  green: 32,
  aqua: 24,
  blue: 26,
  purple: 28,
  magenta: 24,
};

function getWrappedSpans(centerHue: number, halfWidthDeg: number): { left: number; width: number }[] {
  const c = ((centerHue % 360) + 360) % 360;
  const start = c - halfWidthDeg;
  const end = c + halfWidthDeg;
  if (start < 0) {
    return [
      { left: ((start + 360) / 360) * 100, width: (-start / 360) * 100 },
      { left: 0, width: (end / 360) * 100 },
    ];
  }
  if (end > 360) {
    return [
      { left: (start / 360) * 100, width: ((360 - start) / 360) * 100 },
      { left: 0, width: ((end - 360) / 360) * 100 },
    ];
  }
  return [{ left: (start / 360) * 100, width: ((end - start) / 360) * 100 }];
}

/**
 * Unified single-card HSL + Point Color editor matching HslDiagramEditor.tsx & Screenshot 13.10.28.
 * - Band mode renders 3 equal columns (Hue · Sat · Lum)
 * - Point mode renders 4 equal columns (Hue · Sat · Lum · Range)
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
  specBox.setAttribute('role', 'slider');
  specBox.setAttribute('aria-label', 'Image hue spectrum histogram');
  specBox.tabIndex = 0;

  // Calibration hairlines
  const hl1 = document.createElement('span');
  hl1.className = 'oms-hsl-hairline is-1';
  const hl2 = document.createElement('span');
  hl2.className = 'oms-hsl-hairline is-2';

  const spansHost = document.createElement('div');
  spansHost.className = 'oms-hsl-spans';
  spansHost.setAttribute('aria-hidden', 'true');

  const readout = document.createElement('div');
  readout.className = 'oms-hsl-readout tabular-nums';
  const rdSwatchWrap = document.createElement('span');
  rdSwatchWrap.className = 'oms-hsl-rd-pair';
  const rdSwatch = document.createElement('i');
  rdSwatch.className = 'oms-hsl-rd-swatch';
  const rdSwatchAfter = document.createElement('i');
  rdSwatchAfter.className = 'oms-hsl-rd-swatch';
  rdSwatchAfter.hidden = true;
  rdSwatchWrap.append(rdSwatch, rdSwatchAfter);
  const rdText = document.createElement('span');
  readout.append(rdSwatchWrap, rdText);

  const marker = document.createElement('span');
  marker.className = 'oms-hsl-marker';
  const markerShifted = document.createElement('span');
  markerShifted.className = 'oms-hsl-marker is-shifted';
  markerShifted.hidden = true;

  const barsWrap = document.createElement('div');
  barsWrap.className = 'oms-hsl-bars';
  const barEls: HTMLSpanElement[] = [];
  for (let i = 0; i < 60; i++) {
    const b = document.createElement('span');
    b.className = 'oms-hsl-bar';
    barsWrap.appendChild(b);
    barEls.push(b);
  }

  specBox.append(hl1, hl2, spansHost, readout, barsWrap, marker, markerShifted);

  const sideActions = document.createElement('div');
  sideActions.className = 'oms-hsl-side';

  const eyeBtn = document.createElement('button');
  eyeBtn.type = 'button';
  eyeBtn.className = 'oms-hsl-eye-btn';
  eyeBtn.setAttribute('aria-label', 'Pick color from photo');
  eyeBtn.title = 'Pick color from photo';
  eyeBtn.innerHTML = ICONS.pipette;
  eyeBtn.addEventListener('click', () => {
    mode = 'point';
    onTogglePick();
    eyeBtn.classList.toggle('is-on', getPickingState());
  });

  const resetColorBtn = document.createElement('button');
  resetColorBtn.type = 'button';
  resetColorBtn.className = 'oms-hsl-reset-btn';
  resetColorBtn.setAttribute('aria-label', 'Reset current color');
  resetColorBtn.title = 'Reset current color';
  resetColorBtn.innerHTML = ICONS.resetSmall;
  resetColorBtn.hidden = true;
  resetColorBtn.addEventListener('click', () => {
    const e = getEdits();
    if (mode === 'point') {
      onPatch({ pointColor: createDefaultPointColor() }, false);
      mode = 'band';
      if (activeKey === 'range') activeKey = 'sat';
    } else {
      onPatch({ hsl: { ...e.hsl, [activeBand]: { hue: 0, saturation: 0, luminance: 0 } } }, false);
    }
    syncAll();
  });

  sideActions.append(eyeBtn, resetColorBtn);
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
    sb.setAttribute('aria-label', `${ch.label} channel`);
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
    if (k === 'hue') return { min: -50, max: 50, def: 0, fmt: (v: number) => `${formatSigned(v)}°` };
    if (k === 'range') return { min: 14, max: 60, def: 30, fmt: (v: number) => `${Math.round(v)}°` };
    return { min: -100, max: 100, def: 0, fmt: (v: number) => formatSigned(v) };
  };

  // Dynamic 3-col (Band) / 4-col (Point) borderless ParamStrip
  const stripEl = document.createElement('div');
  stripEl.className = 'oms-param-strip is-grid-3 oms-fade-on-scrub';
  const paramMeta: { key: HslParamKey; label: string }[] = [
    { key: 'hue', label: 'Hue' },
    { key: 'sat', label: 'Sat' },
    { key: 'lum', label: 'Lum' },
    { key: 'range', label: 'Range' },
  ];
  const paramBtns = new Map<HslParamKey, { btn: HTMLButtonElement; val: HTMLSpanElement }>();
  for (const pm of paramMeta) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'oms-param-btn';
    b.dataset.param = pm.key;
    const lbl = document.createElement('span');
    lbl.textContent = pm.label;
    const val = document.createElement('span');
    val.className = 'oms-param-val tabular-nums';
    const dot = document.createElement('span');
    dot.className = 'oms-param-dot';
    b.append(lbl, val, dot);
    b.addEventListener('click', () => {
      activeKey = pm.key;
      syncAll();
    });
    stripEl.appendChild(b);
    paramBtns.set(pm.key, { btn: b, val });
  }

  const footer = document.createElement('div');
  footer.className = 'oms-sub-footer oms-fade-on-scrub';
  footer.innerHTML = `
    <button type="button" class="oms-foot-cancel" data-cancel>${ICONS.x} Cancel</button>
    <span class="oms-foot-center">
      <span class="oms-foot-title">HSL</span>
      <button type="button" class="oms-foot-reset" data-reset-all aria-label="Reset all HSL" hidden>${ICONS.reset}</button>
    </span>
    <button type="button" class="oms-foot-done" data-done>${ICONS.check} Done</button>`;
  const resetAllBtn = footer.querySelector<HTMLButtonElement>('[data-reset-all]')!;

  const dial = createVernier({
    ...cfgFor(activeKey),
    value: readVal(activeKey),
    onInput: (val) => {
      writeVal(activeKey, val, true);
      syncReadoutAndStrip();
    },
    onCommit: (val) => {
      writeVal(activeKey, val, false);
      syncReadoutAndStrip();
    },
  });

  // Drag on 60-bar spectrum picks target Point Color hue
  let draggingSpec = false;
  const pickSpectrumHue = (e: PointerEvent) => {
    const r = specBox.getBoundingClientRect();
    const frac = clamp((e.clientX - r.left) / Math.max(1, r.width), 0, 0.999);
    const hueDeg = Math.round(frac * 360);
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

  const syncReadoutAndStrip = () => {
    const e = getEdits();
    const ch = HSL_CHANNELS.find((c) => c.id === activeBand)!;
    const isPoint = mode === 'point';
    const centerHue = isPoint ? e.pointColor.targetHue : ch.hueDeg;
    const halfWidth = isPoint ? e.pointColor.range : CHANNEL_HALF_WIDTH[activeBand];
    const shiftHue = isPoint ? e.pointColor.hueShift : e.hsl[activeBand].hue;
    const shiftedHue = ((centerHue + shiftHue * 0.85) % 360 + 360) % 360;
    const pointHasDelta =
      Math.abs(e.pointColor.hueShift) > 0.1 ||
      Math.abs(e.pointColor.satShift) > 0.1 ||
      Math.abs(e.pointColor.lumShift) > 0.1;
    const bandCur = e.hsl[activeBand];
    const bandHasDelta =
      Math.abs(bandCur.hue) > 0.1 || Math.abs(bandCur.saturation) > 0.1 || Math.abs(bandCur.luminance) > 0.1;

    // Wrapped selection slice overlay
    const spans = getWrappedSpans(centerHue, halfWidth);
    spansHost.innerHTML = spans
      .map(
        (s) =>
          `<div class="oms-hsl-slice${isPoint ? ' is-point' : ''}" style="left:${s.left.toFixed(2)}%;width:${s.width.toFixed(2)}%;--ch:${ch.hex}"></div>`,
      )
      .join('');

    // Top-left floating readout
    if (isPoint) {
      rdSwatch.style.background = e.pointColor.hex;
      const shSat = clamp(e.pointColor.targetSat * (1 + e.pointColor.satShift / 100), 0.05, 1);
      const shLum = clamp(e.pointColor.targetLum + (e.pointColor.lumShift / 100) * 0.25, 0.16, 0.84);
      rdSwatchAfter.style.background = hslToHex(shiftedHue, shSat, shLum);
      rdSwatchAfter.hidden = !pointHasDelta;
      rdText.textContent = `${Math.round(centerHue)}°${pointHasDelta ? ` → ${Math.round(shiftedHue)}°` : ''}`;
      marker.hidden = false;
      marker.style.left = `${(centerHue / 360) * 100}%`;
      markerShifted.hidden = Math.abs(shiftHue) <= 0.5;
      markerShifted.style.left = `${(shiftedHue / 360) * 100}%`;
    } else {
      rdSwatch.style.background = ch.hex;
      rdSwatchAfter.hidden = true;
      rdText.textContent = ch.label;
      marker.hidden = true;
      markerShifted.hidden = true;
    }

    // 60 spectrum bars with in-band vs out-of-band dimming
    const hist = getHistogram60();
    for (let i = 0; i < 60; i++) {
      const energy = hist[i] ?? 0.18;
      const hueDeg = i * 6 + 3;
      const inBand = angularHueDistance(hueDeg, centerHue) <= halfWidth;
      barEls[i].style.height = `${10 + energy * 86}%`;
      barEls[i].style.backgroundColor = hslToHex(hueDeg, 0.86, inBand ? 0.56 : 0.48);
      barEls[i].style.opacity = String(inBand ? 0.56 + energy * 0.44 : 0.22 + energy * 0.25);
    }

    // Presence-weighted 8 channel swatches
    for (const c of HSL_CHANNELS) {
      const btn = swatchBtns.get(c.id)!;
      const v = e.hsl[c.id];
      const mod = !!(v.hue || v.saturation || v.luminance);
      const isAct = !isPoint && c.id === activeBand;
      let maxE = 0.25;
      for (let i = 0; i < 60; i++) {
        if (angularHueDistance(i * 6 + 3, c.hueDeg) <= CHANNEL_HALF_WIDTH[c.id]) {
          maxE = Math.max(maxE, hist[i] ?? 0);
        }
      }
      btn.classList.toggle('is-active', isAct);
      btn.classList.toggle('is-mod', mod);
      btn.style.opacity = String(isAct ? 1 : 0.48 + clamp(maxE, 0, 1) * 0.52);
    }

    eyeBtn.classList.toggle('is-on', getPickingState());
    resetColorBtn.hidden = !(isPoint ? pointHasDelta : bandHasDelta);
    resetAllBtn.hidden = !isHslModified(e);

    // Sync dynamic 3-col (Band) / 4-col (Point) ParamStrip
    stripEl.className = `oms-param-strip ${isPoint ? 'is-grid-4' : 'is-grid-3'} oms-fade-on-scrub`;
    const rangeEntry = paramBtns.get('range')!;
    rangeEntry.btn.hidden = !isPoint;
    for (const pm of paramMeta) {
      const entry = paramBtns.get(pm.key)!;
      const mod = pm.key === 'range'
        ? isPoint && Math.abs(e.pointColor.range - 30) > 0.4
        : Math.abs(readVal(pm.key)) > 0.4;
      const on = pm.key === activeKey;
      entry.btn.classList.toggle('is-active', on);
      entry.btn.classList.toggle('is-mod', mod);
      entry.btn.setAttribute('aria-pressed', String(on));
      entry.val.textContent = mod ? cfgFor(pm.key).fmt(readVal(pm.key)) : '';
    }
  };

  const syncAll = () => {
    if (mode !== 'point' && activeKey === 'range') activeKey = 'sat';
    const cfg = cfgFor(activeKey);
    dial.updateConfig({
      min: cfg.min,
      max: cfg.max,
      step: 1,
      defaultValue: cfg.def,
      value: readVal(activeKey),
      format: cfg.fmt,
    });
    syncReadoutAndStrip();
  };

  footer.querySelector('[data-cancel]')?.addEventListener('click', onCancel);
  footer.querySelector('[data-done]')?.addEventListener('click', onDone);
  resetAllBtn.addEventListener('click', () => {
    mode = 'band';
    onPatch({ hsl: createDefaultHsl(), pointColor: createDefaultPointColor() }, false);
    syncAll();
  });

  el.append(card, stripEl, dial.el, footer);
  syncAll();

  return {
    el,
    syncFromSample() {
      mode = 'point';
      syncAll();
    },
  };
}
