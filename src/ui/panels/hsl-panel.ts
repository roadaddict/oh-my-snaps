import {
  HSL_CHANNELS,
  angularHueDistance,
  clamp,
  clampHueToChannel,
  createDefaultHsl,
  createDefaultPointColor,
  hslToHex,
  hueToNearestChannel,
  isHslModified,
} from '../../engine/edit-math.ts';
import type { EditState, HslChannelId, HslChannelValue } from '../../engine/types.ts';
import { ICONS } from '../icons.ts';
import { createVernier, formatSigned } from '../vernier.ts';

type HslParamKey = 'hue' | 'sat' | 'lum' | 'range';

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

function channelSpec(id: HslChannelId) {
  return HSL_CHANNELS.find((c) => c.id === id) ?? HSL_CHANNELS[0];
}

function isChannelShiftModified(v: HslChannelValue): boolean {
  return Math.abs(v.hue) > 0.1 || Math.abs(v.saturation) > 0.1 || Math.abs(v.luminance) > 0.1;
}

function isChannelCustomTarget(v: HslChannelValue, id: HslChannelId): boolean {
  const spec = channelSpec(id);
  return v.targetHue !== undefined && angularHueDistance(v.targetHue, spec.hueDeg) >= 1;
}

function isChannelCustomRange(v: HslChannelValue, id: HslChannelId): boolean {
  const spec = channelSpec(id);
  return v.range !== undefined && Math.abs(v.range - spec.defaultRange) >= 0.5;
}

function isChannelAnyModified(v: HslChannelValue, id: HslChannelId): boolean {
  return isChannelShiftModified(v) || isChannelCustomTarget(v, id) || isChannelCustomRange(v, id);
}

/**
 * Unified 8-tone independent HSL editor (Red through Magenta).
 * Every tone independently owns Hue, Sat, Lum, Range, and an optional refined targetHue
 * from the Eyedropper or spectrum drag — no hidden separate Point Color slot.
 */
export function createHslPanel(
  getEdits: () => EditState,
  getHistogram60: () => number[],
  getPickingState: () => boolean,
  onTogglePick: () => void,
  onPatch: (patch: Partial<EditState>, coarse?: boolean) => void,
  onCancel: () => void,
  onDone: () => void,
): { el: HTMLElement; syncFromSample: (bandId: HslChannelId) => void } {
  const el = document.createElement('div');
  el.className = 'oms-subsheet oms-hsl-panel';

  const initialEdits = getEdits();
  const firstMod = HSL_CHANNELS.find((c) => isChannelAnyModified(initialEdits.hsl[c.id], c.id));
  let activeBand: HslChannelId = firstMod ? firstMod.id : 'orange';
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

  const otherDotsHost = document.createElement('div');
  otherDotsHost.className = 'oms-hsl-other-dots';
  otherDotsHost.setAttribute('aria-hidden', 'true');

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

  specBox.append(hl1, hl2, spansHost, readout, barsWrap, marker, markerShifted, otherDotsHost);

  const sideActions = document.createElement('div');
  sideActions.className = 'oms-hsl-side';

  const eyeBtn = document.createElement('button');
  eyeBtn.type = 'button';
  eyeBtn.className = 'oms-hsl-eye-btn';
  eyeBtn.setAttribute('aria-label', 'Pick color from photo');
  eyeBtn.title = 'Pick color from photo';
  eyeBtn.innerHTML = ICONS.pipette;
  eyeBtn.addEventListener('click', () => {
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
    onPatch(
      { hsl: { ...e.hsl, [activeBand]: { hue: 0, saturation: 0, luminance: 0 } } },
      false,
    );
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
      activeBand = ch.id;
      if (getPickingState()) onTogglePick();
      syncAll();
    });
    swatchRow.appendChild(sb);
    swatchBtns.set(ch.id, sb);
  }

  card.append(topRow, swatchRow);

  const readVal = (k: HslParamKey): number => {
    const spec = channelSpec(activeBand);
    const ch = getEdits().hsl[activeBand];
    if (k === 'hue') return ch.hue;
    if (k === 'sat') return ch.saturation;
    if (k === 'lum') return ch.luminance;
    return ch.range ?? spec.defaultRange;
  };

  const writeVal = (k: HslParamKey, val: number, coarse: boolean) => {
    const e = getEdits();
    const cur = e.hsl[activeBand];
    const next: HslChannelValue = {
      ...cur,
      hue: k === 'hue' ? val : cur.hue,
      saturation: k === 'sat' ? val : cur.saturation,
      luminance: k === 'lum' ? val : cur.luminance,
      ...(k === 'range' ? { range: val } : {}),
    };
    onPatch({ hsl: { ...e.hsl, [activeBand]: next } }, coarse);
  };

  const cfgFor = (k: HslParamKey) => {
    const spec = channelSpec(activeBand);
    if (k === 'hue') return { min: -50, max: 50, def: 0, fmt: (v: number) => `${formatSigned(v)}°` };
    if (k === 'range') return { min: 14, max: 60, def: spec.defaultRange, fmt: (v: number) => `${Math.round(v)}°` };
    return { min: -100, max: 100, def: 0, fmt: (v: number) => formatSigned(v) };
  };

  // Unified 4-col borderless ParamStrip (Hue · Sat · Lum · Range)
  const stripEl = document.createElement('div');
  stripEl.className = 'oms-param-strip is-grid-4 oms-fade-on-scrub';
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

  // Spectrum pointer gestures:
  // - Tap/drag inside active tone refines its exact targetHue (clamped to tone's territory).
  // - Tap another tone switches to it (preserving any saved picked targetHue & edits!).
  let dragMode: 'none' | 'refine' | 'switch' = 'none';
  let dragStartX = 0;
  let didRefine = false;

  const hueFromPointer = (e: PointerEvent): number => {
    const r = specBox.getBoundingClientRect();
    const frac = clamp((e.clientX - r.left) / Math.max(1, r.width), 0, 0.999);
    return frac * 360;
  };

  const applyRefinedHue = (rawHue: number, coarse: boolean) => {
    const clamped = clampHueToChannel(rawHue, activeBand);
    const e = getEdits();
    const cur = e.hsl[activeBand];
    const hex = hslToHex(clamped, cur.targetSat ?? 0.72, cur.targetLum ?? 0.56);
    onPatch(
      { hsl: { ...e.hsl, [activeBand]: { ...cur, targetHue: clamped, hex } } },
      coarse,
    );
    didRefine = true;
    syncAll();
  };

  specBox.addEventListener('pointerdown', (e) => {
    if (getPickingState()) onTogglePick();
    specBox.setPointerCapture(e.pointerId);
    dragStartX = e.clientX;
    didRefine = false;
    const rawHue = hueFromPointer(e);
    const hitBand = hueToNearestChannel(rawHue);
    if (hitBand === activeBand) {
      dragMode = 'refine';
      applyRefinedHue(rawHue, true);
    } else {
      activeBand = hitBand;
      dragMode = 'switch';
      const cur = getEdits().hsl[hitBand];
      if (!isChannelAnyModified(cur, hitBand)) {
        applyRefinedHue(rawHue, true);
      } else {
        // Preserve saved picked targetHue & edits when switching back via spectrum
        syncAll();
      }
    }
  });

  specBox.addEventListener('pointermove', (e) => {
    if (dragMode === 'none') return;
    const rawHue = hueFromPointer(e);
    if (dragMode === 'refine') {
      applyRefinedHue(rawHue, true);
    } else if (Math.abs(e.clientX - dragStartX) > 6) {
      const hitBand = hueToNearestChannel(rawHue);
      if (hitBand !== activeBand) {
        activeBand = hitBand;
        syncAll();
      }
    }
  });

  const endSpecDrag = () => {
    if (dragMode === 'refine' && didRefine) {
      const cur = getEdits().hsl[activeBand];
      if (cur.targetHue !== undefined) {
        onPatch({ hsl: { ...getEdits().hsl, [activeBand]: { ...cur } } }, false);
      }
    }
    dragMode = 'none';
    didRefine = false;
  };
  specBox.addEventListener('pointerup', endSpecDrag);
  specBox.addEventListener('pointercancel', endSpecDrag);

  const syncReadoutAndStrip = () => {
    const e = getEdits();
    const spec = channelSpec(activeBand);
    const cur = e.hsl[activeBand];
    const centerHue = cur.targetHue ?? spec.hueDeg;
    const halfWidth = cur.range ?? spec.defaultRange;
    const shiftHue = cur.hue;
    const shiftedHue = (((centerHue + shiftHue * 0.9) % 360) + 360) % 360;
    const hasShift = isChannelShiftModified(cur);
    const hasCustomTarget = isChannelCustomTarget(cur, activeBand);
    const hasCustomRange = isChannelCustomRange(cur, activeBand);
    const hasAnyMod = hasShift || hasCustomTarget || hasCustomRange;
    const isRefinedOrActive = hasAnyMod;

    // Wrapped selection slice overlay
    const spans = getWrappedSpans(centerHue, halfWidth);
    spansHost.innerHTML = spans
      .map(
        (s) =>
          `<div class="oms-hsl-slice${isRefinedOrActive ? ' is-point' : ''}" style="left:${s.left.toFixed(2)}%;width:${s.width.toFixed(2)}%;--ch:${spec.hex}"></div>`,
      )
      .join('');

    // Top-edge indicator pips for every OTHER modified tone
    otherDotsHost.innerHTML = HSL_CHANNELS.filter(
      (c) => c.id !== activeBand && isChannelAnyModified(e.hsl[c.id], c.id),
    )
      .map((c) => {
        const chVal = e.hsl[c.id];
        const chHue = chVal.targetHue ?? c.hueDeg;
        return `<span class="oms-hsl-other-dot" style="left:${((chHue % 360) / 360) * 100}%;background:${chVal.hex || c.hex}"></span>`;
      })
      .join('');

    // Top-left floating readout
    const baseHex = cur.hex || (hasCustomTarget ? hslToHex(centerHue, 0.72, 0.56) : spec.hex);
    rdSwatch.style.background = baseHex;
    if (hasShift) {
      const shSat = clamp((cur.targetSat ?? 0.65) * (1 + cur.saturation / 100), 0.05, 1);
      const shLum = clamp((cur.targetLum ?? 0.52) + (cur.luminance / 100) * 0.25, 0.16, 0.84);
      rdSwatchAfter.style.background = hslToHex(shiftedHue, shSat, shLum);
      rdSwatchAfter.hidden = false;
      rdText.textContent = `${spec.label} · ${Math.round(centerHue)}° → ${Math.round(shiftedHue)}°`;
    } else if (hasCustomTarget) {
      rdSwatchAfter.hidden = true;
      rdText.textContent = `${spec.label} · ${Math.round(centerHue)}°`;
    } else {
      rdSwatchAfter.hidden = true;
      rdText.textContent = spec.label;
    }

    // White center needle + shifted accent needle
    marker.hidden = !hasAnyMod;
    marker.style.left = `${(((centerHue % 360) + 360) % 360) / 360 * 100}%`;
    markerShifted.hidden = Math.abs(shiftHue) <= 0.5;
    markerShifted.style.left = `${(shiftedHue / 360) * 100}%`;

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

    // Presence-weighted 8 channel swatches (every edited tone shows its accent dot!)
    for (const c of HSL_CHANNELS) {
      const btn = swatchBtns.get(c.id)!;
      const v = e.hsl[c.id];
      const mod = isChannelAnyModified(v, c.id);
      const isAct = c.id === activeBand;
      let maxE = 0.25;
      for (let i = 0; i < 60; i++) {
        if (angularHueDistance(i * 6 + 3, c.hueDeg) <= c.defaultRange) {
          maxE = Math.max(maxE, hist[i] ?? 0);
        }
      }
      btn.classList.toggle('is-active', isAct);
      btn.classList.toggle('is-mod', mod);
      btn.setAttribute('aria-pressed', String(isAct));
      btn.style.opacity = String(isAct ? 1 : 0.48 + clamp(maxE, 0, 1) * 0.52);
    }

    eyeBtn.classList.toggle('is-on', getPickingState());
    resetColorBtn.hidden = !hasAnyMod;
    resetAllBtn.hidden = !isHslModified(e);

    // Sync unified 4-col ParamStrip (Hue · Sat · Lum · Range)
    for (const pm of paramMeta) {
      const entry = paramBtns.get(pm.key)!;
      const cfg = cfgFor(pm.key);
      const val = readVal(pm.key);
      const mod = Math.abs(val - cfg.def) > 0.4;
      const on = pm.key === activeKey;
      entry.btn.classList.toggle('is-active', on);
      entry.btn.classList.toggle('is-mod', mod);
      entry.btn.setAttribute('aria-pressed', String(on));
      entry.val.textContent = mod ? cfg.fmt(val) : '';
    }
  };

  const syncAll = () => {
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
    onPatch({ hsl: createDefaultHsl(), pointColor: createDefaultPointColor() }, false);
    syncAll();
  });

  el.append(card, stripEl, dial.el, footer);
  syncAll();

  return {
    el,
    syncFromSample(bandId: HslChannelId) {
      activeBand = bandId;
      syncAll();
    },
  };
}
