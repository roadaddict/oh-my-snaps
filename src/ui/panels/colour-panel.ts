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
  isWheelsModified,
} from '../../engine/edit-math.ts';
import type { ColorWheels, EditState, HslChannelId, HslChannelValue } from '../../engine/types.ts';
import { ICONS } from '../icons.ts';
import { createHorizontalWheel, fmtTenths, type TactileDialHandle } from '../tactile-dial.ts';
import { createTactilePad, type TactilePadHandle } from '../tactile-pad.ts';
import { createWheelsPanel, type WheelsPanelHandle } from './wheels-panel.ts';

const PLURAL_BAND: Record<HslChannelId, string> = {
  red: 'Reds',
  orange: 'Oranges',
  yellow: 'Yellows',
  green: 'Greens',
  aqua: 'Aquas',
  blue: 'Blues',
  purple: 'Purples',
  magenta: 'Pinks',
};

type ColourProTab = 'spectrum' | 'wheels';
export type ColourParamKey = 'sat' | 'lum' | 'hue';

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

export function formatColourSampleLabel(
  edits: EditState,
  bandId: HslChannelId,
  paramKey: ColourParamKey,
): string {
  const ch = edits.hsl[bandId];
  if (paramKey === 'sat') return `Richness ${fmtTenths(ch.saturation, 10, true)}`;
  if (paramKey === 'lum') return `Brightness ${fmtTenths(ch.luminance, 10, true)}`;
  return `Hue ${fmtTenths(ch.hue, 5, true)}`;
}

export interface ColourPanelCallbacks {
  getEdits: () => EditState;
  getHistogram60: () => number[];
  getActiveBand: () => HslChannelId;
  getActiveParam: () => ColourParamKey;
  getPadMode: () => boolean;
  onTogglePadMode: () => void;
  onActiveChange: (band: HslChannelId, param: ColourParamKey) => void;
  onPatch: (patch: Partial<EditState>, coarse?: boolean, commitLabel?: string) => void;
  onWheelsChange: (next: ColorWheels, commitLabel?: string) => void;
}

export interface ColourPanelHandle {
  el: HTMLElement;
  syncFromSample: (bandId: HslChannelId) => void;
  syncValues: () => void;
  dispose: () => void;
}

/**
 * Revamped modeless Colour panel matching D Colour & C Colour mockups:
 * 8 circular swatches + Pad toggle + [⊞] expand + 3 horizontal recessed tactile wheels (or 2D Colour Pad).
 * Expanding [⊞] reveals Spectrum & Range (60-bar live hue histogram + Range) and 3-way Wheels.
 */
export function createColourPanel(cb: ColourPanelCallbacks): ColourPanelHandle {
  const el = document.createElement('div');
  el.className = 'oms-tool-panel oms-colour-panel';

  let activeBand: HslChannelId = cb.getActiveBand();
  let activeParam: ColourParamKey = cb.getActiveParam();
  let expanded = false;
  let proTab: ColourProTab = 'spectrum';

  // Top row: 8 circular color swatches + Pad toggle + [⊞] expand
  const topRow = document.createElement('div');
  topRow.className = 'oms-colour-top oms-fade-on-scrub';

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
      cb.onActiveChange(activeBand, activeParam);
      syncAll();
    });
    swatchRow.appendChild(sb);
    swatchBtns.set(ch.id, sb);
  }

  const topActs = document.createElement('div');
  topActs.className = 'oms-colour-top-acts';

  const padBtn = document.createElement('button');
  padBtn.type = 'button';
  padBtn.className = 'oms-circle-icon-btn oms-pad-toggle';
  padBtn.setAttribute('data-pad-toggle', 'colour');

  const expandBtn = document.createElement('button');
  expandBtn.type = 'button';
  expandBtn.className = 'oms-circle-icon-btn oms-expand-btn';
  expandBtn.setAttribute('aria-label', 'Toggle spectrum and color wheels');
  expandBtn.setAttribute('data-expand', 'colour');
  expandBtn.innerHTML = ICONS.gridExpand;

  topActs.append(padBtn, expandBtn);
  topRow.append(swatchRow, topActs);

  const body = document.createElement('div');
  body.className = 'oms-colour-body';

  el.append(topRow, body);

  let richWheel: TactileDialHandle | null = null;
  let lumWheel: TactileDialHandle | null = null;
  let hueWheel: TactileDialHandle | null = null;
  let rangeWheel: TactileDialHandle | null = null;
  let padHandle: TactilePadHandle | null = null;
  let wheelsHandle: WheelsPanelHandle | null = null;
  let specRefs: {
    spansHost: HTMLElement;
    otherDotsHost: HTMLElement;
    rdSwatch: HTMLElement;
    rdSwatchAfter: HTMLElement;
    rdText: HTMLElement;
    marker: HTMLElement;
    markerShifted: HTMLElement;
    barEls: HTMLSpanElement[];
    resetBtn: HTMLButtonElement;
  } | null = null;

  const updateChannel = (patch: Partial<HslChannelValue>, coarse: boolean, commitLabel?: string) => {
    const e = cb.getEdits();
    const cur = e.hsl[activeBand];
    cb.onPatch(
      { hsl: { ...e.hsl, [activeBand]: { ...cur, ...patch } } },
      coarse,
      commitLabel,
    );
  };

  const syncSwatches = () => {
    const e = cb.getEdits();
    const hist = cb.getHistogram60();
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
      btn.style.opacity = String(isAct ? 1 : 0.62 + clamp(maxE, 0, 1) * 0.38);
    }
    const isPad = cb.getPadMode() && !expanded;
    padBtn.innerHTML = isPad ? ICONS.dialsToggle : ICONS.padDots;
    padBtn.setAttribute('aria-label', isPad ? 'Switch to Dials mode' : 'Switch to Pad mode');
    padBtn.classList.toggle('is-on', isPad);
    expandBtn.classList.toggle('is-on', expanded);
  };

  const syncSpectrum = () => {
    if (!specRefs) return;
    const e = cb.getEdits();
    const spec = channelSpec(activeBand);
    const cur = e.hsl[activeBand];
    const centerHue = cur.targetHue ?? spec.hueDeg;
    const halfWidth = cur.range ?? spec.defaultRange;
    const shiftHue = cur.hue;
    const shiftedHue = (((centerHue + shiftHue * 0.9) % 360) + 360) % 360;
    const hasShift = isChannelShiftModified(cur);
    const hasCustomTarget = isChannelCustomTarget(cur, activeBand);
    const hasAnyMod = hasShift || hasCustomTarget || isChannelCustomRange(cur, activeBand);

    const spans = getWrappedSpans(centerHue, halfWidth);
    specRefs.spansHost.innerHTML = spans
      .map(
        (s) =>
          `<div class="oms-hsl-slice${hasAnyMod ? ' is-point' : ''}" style="left:${s.left.toFixed(2)}%;width:${s.width.toFixed(2)}%;--ch:${spec.hex}"></div>`,
      )
      .join('');

    specRefs.otherDotsHost.innerHTML = HSL_CHANNELS.filter(
      (c) => c.id !== activeBand && isChannelAnyModified(e.hsl[c.id], c.id),
    )
      .map((c) => {
        const chVal = e.hsl[c.id];
        const chHue = chVal.targetHue ?? c.hueDeg;
        return `<span class="oms-hsl-other-dot" style="left:${((chHue % 360) / 360) * 100}%;background:${chVal.hex || c.hex}"></span>`;
      })
      .join('');

    const baseHex = cur.hex || (hasCustomTarget ? hslToHex(centerHue, 0.72, 0.56) : spec.hex);
    specRefs.rdSwatch.style.background = baseHex;
    if (hasShift) {
      const shSat = clamp((cur.targetSat ?? 0.65) * (1 + cur.saturation / 100), 0.05, 1);
      const shLum = clamp((cur.targetLum ?? 0.52) + (cur.luminance / 100) * 0.25, 0.16, 0.84);
      specRefs.rdSwatchAfter.style.background = hslToHex(shiftedHue, shSat, shLum);
      specRefs.rdSwatchAfter.hidden = false;
      specRefs.rdText.textContent = `${spec.label} · ${Math.round(centerHue)}° → ${Math.round(shiftedHue)}°`;
    } else {
      specRefs.rdSwatchAfter.hidden = true;
      specRefs.rdText.textContent = hasCustomTarget ? `${spec.label} · ${Math.round(centerHue)}°` : spec.label;
    }

    specRefs.marker.hidden = !hasAnyMod;
    specRefs.marker.style.left = `${(((centerHue % 360) + 360) % 360) / 360 * 100}%`;
    specRefs.markerShifted.hidden = Math.abs(shiftHue) <= 0.5;
    specRefs.markerShifted.style.left = `${(shiftedHue / 360) * 100}%`;

    const hist = cb.getHistogram60();
    for (let i = 0; i < 60; i++) {
      const energy = hist[i] ?? 0.18;
      const hueDeg = i * 6 + 3;
      const inBand = angularHueDistance(hueDeg, centerHue) <= halfWidth;
      specRefs.barEls[i].style.height = `${10 + energy * 86}%`;
      specRefs.barEls[i].style.backgroundColor = hslToHex(hueDeg, 0.86, inBand ? 0.56 : 0.48);
      specRefs.barEls[i].style.opacity = String(inBand ? 0.56 + energy * 0.44 : 0.22 + energy * 0.25);
    }

    specRefs.resetBtn.textContent = hasAnyMod ? `Reset ${spec.label}` : 'Reset all';
    specRefs.resetBtn.hidden = !(hasAnyMod || isHslModified(e));
    rangeWheel?.setValue(cur.range ?? spec.defaultRange);
  };

  const syncAll = () => {
    syncSwatches();
    const cur = cb.getEdits().hsl[activeBand];
    const spec = channelSpec(activeBand);
    richWheel?.setValue(cur.saturation);
    lumWheel?.setValue(cur.luminance);
    hueWheel?.setValue(cur.hue);
    richWheel?.setActive(activeParam === 'sat');
    lumWheel?.setActive(activeParam === 'lum');
    hueWheel?.setActive(activeParam === 'hue');
    if (padHandle) {
      padHandle.setTitle(PLURAL_BAND[activeBand]);
      padHandle.setHue(cur.targetHue ?? spec.hueDeg);
      padHandle.setValues(cur.saturation, cur.luminance);
    }
    syncSpectrum();
    wheelsHandle?.syncValues();
  };

  const renderPrimary = () => {
    const ch = cb.getEdits().hsl[activeBand];
    const stack = document.createElement('div');
    stack.className = 'oms-hwheel-stack';

    richWheel = createHorizontalWheel({
      label: 'Richness',
      icon: ICONS.droplet,
      min: -100,
      max: 100,
      step: 2,
      defaultValue: 0,
      value: ch.saturation,
      displayScale: 10,
      tickStep: 2,
      minorTicks: 1,
      majorPx: 30,
      signed: true,
      onFocus: () => {
        activeParam = 'sat';
        cb.onActiveChange(activeBand, activeParam);
        syncSwatches();
        richWheel?.setActive(true);
        lumWheel?.setActive(false);
        hueWheel?.setActive(false);
      },
      onInput: (val) => {
        activeParam = 'sat';
        cb.onActiveChange(activeBand, activeParam);
        updateChannel({ saturation: val }, true);
        syncSwatches();
      },
      onCommit: (val) => {
        activeParam = 'sat';
        cb.onActiveChange(activeBand, activeParam);
        updateChannel({ saturation: val }, false, `${channelSpec(activeBand).label} Richness ${fmtTenths(val, 10, true)}`);
        syncSwatches();
      },
    });

    lumWheel = createHorizontalWheel({
      label: 'Brightness',
      icon: ICONS.sunSm,
      min: -100,
      max: 100,
      step: 2,
      defaultValue: 0,
      value: ch.luminance,
      displayScale: 10,
      tickStep: 2,
      minorTicks: 1,
      majorPx: 30,
      signed: true,
      onFocus: () => {
        activeParam = 'lum';
        cb.onActiveChange(activeBand, activeParam);
        richWheel?.setActive(false);
        lumWheel?.setActive(true);
        hueWheel?.setActive(false);
      },
      onInput: (val) => {
        activeParam = 'lum';
        cb.onActiveChange(activeBand, activeParam);
        updateChannel({ luminance: val }, true);
        syncSwatches();
      },
      onCommit: (val) => {
        activeParam = 'lum';
        cb.onActiveChange(activeBand, activeParam);
        updateChannel({ luminance: val }, false, `${channelSpec(activeBand).label} Brightness ${fmtTenths(val, 10, true)}`);
        syncSwatches();
      },
    });

    hueWheel = createHorizontalWheel({
      label: 'Hue',
      icon: ICONS.huePie,
      min: -50,
      max: 50,
      step: 1,
      defaultValue: 0,
      value: ch.hue,
      displayScale: 5,
      tickStep: 2,
      minorTicks: 1,
      majorPx: 30,
      signed: true,
      onFocus: () => {
        activeParam = 'hue';
        cb.onActiveChange(activeBand, activeParam);
        richWheel?.setActive(false);
        lumWheel?.setActive(false);
        hueWheel?.setActive(true);
      },
      onInput: (val) => {
        activeParam = 'hue';
        cb.onActiveChange(activeBand, activeParam);
        updateChannel({ hue: val }, true);
        syncSwatches();
      },
      onCommit: (val) => {
        activeParam = 'hue';
        cb.onActiveChange(activeBand, activeParam);
        updateChannel({ hue: val }, false, `${channelSpec(activeBand).label} Hue ${fmtTenths(val, 5, true)}`);
        syncSwatches();
      },
    });

    stack.append(richWheel.el, lumWheel.el, hueWheel.el);
    body.appendChild(stack);
  };

  const renderExpanded = () => {
    const subNav = document.createElement('div');
    subNav.className = 'oms-sub-nav oms-fade-on-scrub';
    const bSpec = document.createElement('button');
    bSpec.type = 'button';
    bSpec.className = `oms-sub-pill${proTab === 'spectrum' ? ' is-active' : ''}`;
    bSpec.dataset.colourPro = 'spectrum';
    bSpec.textContent = 'Spectrum & Range';
    bSpec.addEventListener('click', () => {
      proTab = 'spectrum';
      renderBody();
    });

    const bWheels = document.createElement('button');
    bWheels.type = 'button';
    bWheels.className = `oms-sub-pill${proTab === 'wheels' ? ' is-active' : ''}`;
    bWheels.dataset.colourPro = 'wheels';
    bWheels.textContent = 'Wheels';
    if (isWheelsModified(cb.getEdits().wheels)) bWheels.classList.add('is-mod');
    bWheels.addEventListener('click', () => {
      proTab = 'wheels';
      renderBody();
    });

    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'oms-preset-chip oms-colour-reset-chip';
    resetBtn.hidden = true;
    resetBtn.addEventListener('click', () => {
      const e = cb.getEdits();
      const spec = channelSpec(activeBand);
      if (isChannelAnyModified(e.hsl[activeBand], activeBand)) {
        cb.onPatch(
          { hsl: { ...e.hsl, [activeBand]: { hue: 0, saturation: 0, luminance: 0 } } },
          false,
          `Reset ${spec.label}`,
        );
      } else {
        cb.onPatch({ hsl: createDefaultHsl(), pointColor: createDefaultPointColor() }, false, 'Reset colour');
      }
      syncAll();
    });

    subNav.append(bSpec, bWheels);
    if (proTab === 'spectrum') subNav.appendChild(resetBtn);
    body.appendChild(subNav);

    if (proTab === 'wheels') {
      wheelsHandle = createWheelsPanel(cb.getEdits, cb.onWheelsChange);
      body.appendChild(wheelsHandle.el);
      return;
    }

    const specBox = document.createElement('div');
    specBox.className = 'oms-hsl-spectrum oms-fade-on-scrub';
    specBox.setAttribute('role', 'slider');
    specBox.setAttribute('aria-label', 'Image hue spectrum histogram');
    specBox.tabIndex = 0;

    const hl1 = document.createElement('span');
    hl1.className = 'oms-hsl-hairline is-1';
    const hl2 = document.createElement('span');
    hl2.className = 'oms-hsl-hairline is-2';
    const spansHost = document.createElement('div');
    spansHost.className = 'oms-hsl-spans';
    const otherDotsHost = document.createElement('div');
    otherDotsHost.className = 'oms-hsl-other-dots';

    const readout = document.createElement('div');
    readout.className = 'oms-hsl-readout tabular-nums';
    const rdPair = document.createElement('span');
    rdPair.className = 'oms-hsl-rd-pair';
    const rdSwatch = document.createElement('i');
    rdSwatch.className = 'oms-hsl-rd-swatch';
    const rdSwatchAfter = document.createElement('i');
    rdSwatchAfter.className = 'oms-hsl-rd-swatch';
    rdSwatchAfter.hidden = true;
    rdPair.append(rdSwatch, rdSwatchAfter);
    const rdText = document.createElement('span');
    readout.append(rdPair, rdText);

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
    specRefs = { spansHost, otherDotsHost, rdSwatch, rdSwatchAfter, rdText, marker, markerShifted, barEls, resetBtn };

    let dragMode: 'none' | 'refine' | 'switch' = 'none';
    let dragStartX = 0;
    let didRefine = false;

    const hueFromPointer = (e: PointerEvent) => {
      const r = specBox.getBoundingClientRect();
      return clamp((e.clientX - r.left) / Math.max(1, r.width), 0, 0.999) * 360;
    };

    const applyRefinedHue = (rawHue: number, coarse: boolean) => {
      const clamped = clampHueToChannel(rawHue, activeBand);
      const cur = cb.getEdits().hsl[activeBand];
      const hex = hslToHex(clamped, cur.targetSat ?? 0.72, cur.targetLum ?? 0.56);
      updateChannel({ targetHue: clamped, hex }, coarse);
      didRefine = true;
      syncAll();
    };

    specBox.addEventListener('pointerdown', (e) => {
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
        cb.onActiveChange(activeBand, activeParam);
        dragMode = 'switch';
        if (!isChannelAnyModified(cb.getEdits().hsl[hitBand], hitBand)) {
          applyRefinedHue(rawHue, true);
        } else {
          syncAll();
        }
      }
    });
    specBox.addEventListener('pointermove', (e) => {
      if (dragMode === 'none') return;
      const rawHue = hueFromPointer(e);
      if (dragMode === 'refine') applyRefinedHue(rawHue, true);
      else if (Math.abs(e.clientX - dragStartX) > 6) {
        const hitBand = hueToNearestChannel(rawHue);
        if (hitBand !== activeBand) {
          activeBand = hitBand;
          cb.onActiveChange(activeBand, activeParam);
          syncAll();
        }
      }
    });
    const endSpec = () => {
      if (dragMode === 'refine' && didRefine) {
        const cur = cb.getEdits().hsl[activeBand];
        updateChannel({ targetHue: cur.targetHue }, false, `${channelSpec(activeBand).label} hue target`);
      }
      dragMode = 'none';
      didRefine = false;
    };
    specBox.addEventListener('pointerup', endSpec);
    specBox.addEventListener('pointercancel', endSpec);

    const spec = channelSpec(activeBand);
    rangeWheel = createHorizontalWheel({
      label: 'Range',
      icon: ICONS.sliders,
      min: 14,
      max: 60,
      step: 1,
      defaultValue: spec.defaultRange,
      value: cb.getEdits().hsl[activeBand].range ?? spec.defaultRange,
      displayScale: 10,
      tickStep: 1,
      minorTicks: 0,
      majorPx: 28,
      signed: false,
      format: (v) => `${Math.round(v)}°`,
      formatTick: (dv) => `${Math.round(dv * 10)}°`,
      onInput: (val) => {
        updateChannel({ range: val }, true);
        syncSpectrum();
      },
      onCommit: (val) => {
        updateChannel({ range: val }, false, `${channelSpec(activeBand).label} range ${Math.round(val)}°`);
        syncSpectrum();
      },
    });

    body.append(specBox, rangeWheel.el);
    syncSpectrum();
  };

  const disposeBody = () => {
    padHandle?.dispose();
    padHandle = null;
    richWheel = null;
    lumWheel = null;
    hueWheel = null;
    rangeWheel = null;
    wheelsHandle = null;
    specRefs = null;
    body.innerHTML = '';
  };

  const renderPad = () => {
    const spec = channelSpec(activeBand);
    const ch = cb.getEdits().hsl[activeBand];
    padHandle = createTactilePad({
      title: PLURAL_BAND[activeBand],
      theme: 'colour',
      hueDeg: ch.targetHue ?? spec.hueDeg,
      xAxis: {
        min: -100,
        max: 100,
        step: 2,
        defaultValue: 0,
        value: ch.saturation,
        displayScale: 10,
        negLabel: 'Quieter',
        posLabel: 'Richer',
      },
      yAxis: {
        min: -100,
        max: 100,
        step: 2,
        defaultValue: 0,
        value: ch.luminance,
        displayScale: 10,
        negLabel: 'Deeper',
        posLabel: 'Lighter',
      },
      onInput: (sat, lum, dominant) => {
        activeParam = dominant === 'x' ? 'sat' : 'lum';
        cb.onActiveChange(activeBand, activeParam);
        updateChannel({ saturation: sat, luminance: lum }, true);
        syncSwatches();
      },
      onCommit: (sat, lum) => {
        updateChannel(
          { saturation: sat, luminance: lum },
          false,
          `${channelSpec(activeBand).label} ${fmtTenths(sat, 10, true)} / ${fmtTenths(lum, 10, true)}`,
        );
        syncSwatches();
      },
    });
    body.appendChild(padHandle.el);
  };

  const renderBody = () => {
    disposeBody();
    topRow.classList.toggle('is-wheels-mode', expanded && proTab === 'wheels');
    if (expanded) renderExpanded();
    else if (cb.getPadMode()) renderPad();
    else renderPrimary();
    syncAll();
  };

  padBtn.addEventListener('click', () => {
    if (expanded) expanded = false;
    cb.onTogglePadMode();
    renderBody();
  });

  expandBtn.addEventListener('click', () => {
    if (cb.getPadMode()) cb.onTogglePadMode();
    expanded = !expanded;
    renderBody();
  });

  renderBody();

  return {
    el,
    syncFromSample(bandId: HslChannelId) {
      activeBand = bandId;
      cb.onActiveChange(activeBand, activeParam);
      syncAll();
    },
    syncValues: syncAll,
    dispose: disposeBody,
  };
}
