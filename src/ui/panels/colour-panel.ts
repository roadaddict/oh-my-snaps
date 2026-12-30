import {
  HSL_CHANNELS,
  angularHueDistance,
  clamp,
  clampHueToChannel,
  createDefaultHsl,
  createDefaultPointColor,
  getGraphHueSpans,
  graphXToHue,
  hslToHex,
  hueToGraphX,
  hueToNearestChannel,
  isHslModified,
  isWheelsModified,
} from '../../engine/edit-math.ts';
import type { ColorWheels, EditState, HslChannelId, HslChannelValue } from '../../engine/types.ts';
import { ICONS } from '../icons.ts';
import { createHorizontalWheel, fmtDialValue, type TactileDialHandle } from '../tactile-dial.ts';
import { createTactilePad, type TactilePadHandle } from '../tactile-pad.ts';
import { createWheelsPanel, type WheelsPanelHandle } from './wheels-panel.ts';

export type ColourParamKey = 'sat' | 'lum' | 'hue';
export type ColourProTab = 'spectrum' | 'wheels';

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
  band: HslChannelId,
  param: ColourParamKey,
): string {
  const ch = edits.hsl[band];
  if (param === 'sat') return `Richness ${fmtDialValue(ch.saturation, 1, true)}`;
  if (param === 'lum') return `Brightness ${fmtDialValue(ch.luminance, 1, true)}`;
  return `Hue ${fmtDialValue(ch.hue, 0.5, true)}`;
}

export function isColourModified(e: EditState): boolean {
  return isHslModified(e) || isWheelsModified(e.wheels);
}

export interface ColourPanelCallbacks {
  getEdits: () => EditState;
  getHistogram: () => number[];
  getActiveBand: () => HslChannelId;
  getActiveParam: () => ColourParamKey;
  getPadMode: () => boolean;
  initialProMode?: ColourProTab | null;
  onTogglePadMode: () => void;
  dockedPadHost?: HTMLElement | null;
  canDockPad?: () => boolean;
  isDockedPadOpen?: () => boolean;
  onToggleDockedPad?: () => void;
  onActiveChange: (band: HslChannelId, param: ColourParamKey) => void;
  onPatch: (patch: Partial<EditState>, coarse?: boolean, commitLabel?: string) => void;
  onWheelsChange: (next: ColorWheels, commitLabel?: string) => void;
}

export interface ColourPanelHandle {
  el: HTMLElement;
  syncFromSample: (bandId: HslChannelId) => void;
  setProMode: (tab: ColourProTab | null) => void;
  syncValues: () => void;
  dispose: () => void;
}

/**
 * Colour panel aligned with mockups + live Color Graph replacing circular swatches:
 * - Top row: compact 64-bar band-aligned Hue Spectrum Color Graph (8 groups × 8 bars over matching 8 swatches) + Sliders/Pad toggle (NO [⊞]).
 * - Primary mode: 3 machined horizontal barrel wheels (Richness, Brightness, Hue) with active-band colored dots.
 * - Pad mode: 2D Colour dot-matrix pad with magnifying loupe.
 * - Pro mode (via ••• More -> Color Wheels & Range): Range wheel & 3-way Wheels with ← Colour back pill.
 */
export function createColourPanel(cb: ColourPanelCallbacks): ColourPanelHandle {
  const el = document.createElement('div');
  el.className = 'oms-tool-panel oms-colour-panel';

  let activeBand: HslChannelId = cb.getActiveBand();
  let activeParam: ColourParamKey = cb.getActiveParam();
  let proTab: ColourProTab | null = cb.initialProMode ?? null;

  const topRow = document.createElement('div');
  topRow.className = 'oms-colour-top oms-fade-on-scrub';

  const proBackBtn = document.createElement('button');
  proBackBtn.type = 'button';
  proBackBtn.className = 'oms-pro-back-pill';
  proBackBtn.dataset.proBack = 'colour';
  proBackBtn.innerHTML = `${ICONS.back}<span>Colour</span>`;
  proBackBtn.hidden = !proTab;

  // Compact live 60-bar Photo Hue Spectrum Color Graph replacing circular swatches
  const graphWrap = document.createElement('div');
  graphWrap.className = 'oms-colour-graph';
  graphWrap.setAttribute('aria-label', 'Live color spectrum graph');

  const specBox = document.createElement('div');
  specBox.className = 'oms-hsl-spectrum oms-colour-graph-well';
  specBox.setAttribute('role', 'slider');
  specBox.setAttribute('aria-label', 'Select or refine hue band');
  specBox.tabIndex = 0;

  const spansHost = document.createElement('div');
  spansHost.className = 'oms-hsl-spans';
  const otherDotsHost = document.createElement('div');
  otherDotsHost.className = 'oms-hsl-other-dots';

  const readout = document.createElement('div');
  readout.className = 'oms-hsl-readout tabular-nums';
  const rdDot = document.createElement('i');
  rdDot.className = 'oms-hsl-rd-swatch';
  const rdText = document.createElement('span');
  const graphResetBtn = document.createElement('button');
  graphResetBtn.type = 'button';
  graphResetBtn.className = 'oms-colour-graph-reset';
  graphResetBtn.setAttribute('aria-label', 'Reset active color band');
  graphResetBtn.innerHTML = ICONS.resetSmall;
  graphResetBtn.hidden = true;
  readout.append(rdDot, rdText, graphResetBtn);

  const marker = document.createElement('span');
  marker.className = 'oms-hsl-marker';
  const markerShifted = document.createElement('span');
  markerShifted.className = 'oms-hsl-marker is-shifted';
  markerShifted.hidden = true;

  const barsWrap = document.createElement('div');
  barsWrap.className = 'oms-hsl-bars';
  const BARS_PER_BAND = 8;
  const TOTAL_BARS = HSL_CHANNELS.length * BARS_PER_BAND;
  const barEls: HTMLSpanElement[] = [];
  for (const ch of HSL_CHANNELS) {
    const grp = document.createElement('div');
    grp.className = 'oms-hsl-band-group';
    grp.dataset.bandGroup = ch.id;
    for (let j = 0; j < BARS_PER_BAND; j++) {
      const b = document.createElement('span');
      b.className = 'oms-hsl-bar';
      grp.appendChild(b);
      barEls.push(b);
    }
    barsWrap.appendChild(grp);
  }

  specBox.append(spansHost, barsWrap, marker, markerShifted, otherDotsHost, readout);

  // Aligned 8-zone quick-tap color bar directly beneath the histogram bars
  const zoneStrip = document.createElement('div');
  zoneStrip.className = 'oms-colour-zones';
  const zoneBtns = new Map<HslChannelId, HTMLButtonElement>();
  for (const ch of HSL_CHANNELS) {
    const zb = document.createElement('button');
    zb.type = 'button';
    zb.className = 'oms-colour-zone';
    zb.dataset.band = ch.id;
    zb.style.setProperty('--sw', ch.hex);
    zb.setAttribute('aria-label', `${ch.label} band`);
    zb.addEventListener('click', () => {
      activeBand = ch.id;
      cb.onActiveChange(activeBand, activeParam);
      syncAll();
    });
    zoneStrip.appendChild(zb);
    zoneBtns.set(ch.id, zb);
  }
  graphWrap.append(specBox, zoneStrip);

  const padBtn = document.createElement('button');
  padBtn.type = 'button';
  padBtn.className = 'oms-circle-icon-btn oms-pad-toggle';
  padBtn.setAttribute('data-pad-toggle', 'colour');

  const proRow = document.createElement('div');
  proRow.className = 'oms-colour-pro-row oms-fade-on-scrub';
  proRow.hidden = true;

  const proSubNav = document.createElement('div');
  proSubNav.className = 'oms-sub-nav oms-pro-inline-nav no-scrollbar';
  const proWheelsBtn = document.createElement('button');
  proWheelsBtn.type = 'button';
  proWheelsBtn.className = 'oms-sub-pill';
  proWheelsBtn.dataset.colourPro = 'wheels';
  proWheelsBtn.textContent = 'Wheels';
  proWheelsBtn.addEventListener('click', () => {
    proTab = 'wheels';
    renderBody();
  });
  const proRangeBtn = document.createElement('button');
  proRangeBtn.type = 'button';
  proRangeBtn.className = 'oms-sub-pill';
  proRangeBtn.dataset.colourPro = 'spectrum';
  proRangeBtn.textContent = 'Hue Range';
  proRangeBtn.addEventListener('click', () => {
    proTab = 'spectrum';
    renderBody();
  });
  proSubNav.append(proWheelsBtn, proRangeBtn);
  proRow.append(proBackBtn, proSubNav);

  topRow.append(graphWrap, padBtn);

  const body = document.createElement('div');
  body.className = 'oms-colour-body';

  el.append(proRow, topRow, body);

  let richWheel: TactileDialHandle | null = null;
  let lumWheel: TactileDialHandle | null = null;
  let hueWheel: TactileDialHandle | null = null;
  let rangeWheel: TactileDialHandle | null = null;
  let padHandle: TactilePadHandle | null = null;
  let wheelsHandle: WheelsPanelHandle | null = null;

  const getActiveDotHex = (): string => {
    const cur = cb.getEdits().hsl[activeBand];
    const spec = channelSpec(activeBand);
    return cur.hex || (isChannelCustomTarget(cur, activeBand) ? hslToHex(cur.targetHue ?? spec.hueDeg, 0.72, 0.56) : spec.hex);
  };

  const updateChannel = (patch: Partial<HslChannelValue>, coarse: boolean, commitLabel?: string) => {
    const e = cb.getEdits();
    const cur = e.hsl[activeBand];
    cb.onPatch(
      { hsl: { ...e.hsl, [activeBand]: { ...cur, ...patch } } },
      coarse,
      commitLabel,
    );
  };

  graphResetBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const edits = cb.getEdits();
    const spec = channelSpec(activeBand);
    if (isChannelAnyModified(edits.hsl[activeBand], activeBand)) {
      cb.onPatch(
        { hsl: { ...edits.hsl, [activeBand]: { hue: 0, saturation: 0, luminance: 0 } } },
        false,
        `Reset ${spec.label}`,
      );
    } else {
      cb.onPatch({ hsl: createDefaultHsl(), pointColor: createDefaultPointColor() }, false, 'Reset colour');
    }
    syncAll();
  });

  // Pointer drag/tap on the live Color Graph switches band or refines target hue
  let dragMode: 'none' | 'refine' | 'switch' = 'none';
  let dragStartX = 0;
  let didRefine = false;

  const hueFromPointer = (e: PointerEvent) => {
    const r = specBox.getBoundingClientRect();
    const x = clamp((e.clientX - r.left) / Math.max(1, r.width), 0, 0.999999);
    return graphXToHue(x);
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
    if ((e.target as HTMLElement).closest('button')) return;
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
      syncAll();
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

  const syncGraph = () => {
    const e = cb.getEdits();
    const spec = channelSpec(activeBand);
    const cur = e.hsl[activeBand];
    const centerHue = cur.targetHue ?? spec.hueDeg;
    const halfWidth = cur.range ?? spec.defaultRange;
    const shiftHue = cur.hue;
    const shiftedHue = (((centerHue + shiftHue * 0.9) % 360) + 360) % 360;
    const hasCustomTarget = isChannelCustomTarget(cur, activeBand);
    const hasAnyMod = isChannelShiftModified(cur) || hasCustomTarget || isChannelCustomRange(cur, activeBand);
    const baseHex = getActiveDotHex();

    const spans = getGraphHueSpans(centerHue, halfWidth);
    spansHost.innerHTML = spans
      .map(
        (s) =>
          `<div class="oms-hsl-slice${hasAnyMod ? ' is-point' : ''}" style="left:${s.left.toFixed(2)}%;width:${s.width.toFixed(2)}%;--ch:${baseHex}"></div>`,
      )
      .join('');

    otherDotsHost.innerHTML = HSL_CHANNELS.filter(
      (c) => c.id !== activeBand && isChannelAnyModified(e.hsl[c.id], c.id),
    )
      .map((c) => {
        const chVal = e.hsl[c.id];
        const chHue = chVal.targetHue ?? c.hueDeg;
        return `<span class="oms-hsl-other-dot" style="left:${(hueToGraphX(chHue) * 100).toFixed(2)}%;background:${chVal.hex || c.hex}"></span>`;
      })
      .join('');

    const centerX = hueToGraphX(centerHue);
    readout.classList.toggle('is-right', centerX < 0.45);
    rdDot.style.background = baseHex;
    rdText.textContent = hasCustomTarget ? `${PLURAL_BAND[activeBand]} ${Math.round(centerHue)}°` : PLURAL_BAND[activeBand];
    graphResetBtn.hidden = !isChannelAnyModified(cur, activeBand);

    marker.hidden = false;
    marker.style.left = `${(centerX * 100).toFixed(2)}%`;
    markerShifted.hidden = Math.abs(shiftHue) <= 0.5;
    markerShifted.style.left = `${(hueToGraphX(shiftedHue) * 100).toFixed(2)}%`;

    const hist = cb.getHistogram();
    for (let i = 0; i < TOTAL_BARS; i++) {
      const energy = hist[i] ?? 0.2;
      const hueDeg = graphXToHue((i + 0.5) / TOTAL_BARS);
      const inBand = angularHueDistance(hueDeg, centerHue) <= halfWidth;
      barEls[i].style.height = `${16 + energy * 80}%`;
      barEls[i].style.backgroundColor = hslToHex(hueDeg, 0.82, inBand ? 0.58 : 0.46);
      barEls[i].style.opacity = String(inBand ? 0.62 + energy * 0.38 : 0.24 + energy * 0.22);
    }

    for (const c of HSL_CHANNELS) {
      const zb = zoneBtns.get(c.id)!;
      const isAct = c.id === activeBand;
      const mod = isChannelAnyModified(e.hsl[c.id], c.id);
      zb.classList.toggle('is-active', isAct);
      zb.classList.toggle('is-mod', mod);
      zb.setAttribute('aria-pressed', String(isAct));
    }

    const dockMode = Boolean(cb.canDockPad?.() && cb.dockedPadHost);
    const isPad = (dockMode ? Boolean(cb.isDockedPadOpen?.()) : cb.getPadMode()) && !proTab;
    proRow.hidden = !proTab;
    proBackBtn.hidden = !proTab;
    proWheelsBtn.classList.toggle('is-active', proTab === 'wheels');
    proWheelsBtn.classList.toggle('is-mod', isWheelsModified(e.wheels));
    proRangeBtn.classList.toggle('is-active', proTab === 'spectrum');
    topRow.hidden = proTab === 'wheels';
    graphWrap.hidden = proTab === 'wheels';
    padBtn.hidden = Boolean(proTab);
    padBtn.innerHTML = dockMode ? ICONS.padDots : (isPad ? ICONS.dialsToggle : ICONS.padDots);
    padBtn.setAttribute(
      'aria-label',
      dockMode
        ? (isPad ? 'Hide Magic Pad' : 'Show Magic Pad')
        : (isPad ? 'Switch to Dials mode' : 'Switch to Pad mode'),
    );
    padBtn.classList.toggle('is-on', isPad);

    rangeWheel?.setValue(cur.range ?? spec.defaultRange);
  };

  const syncAll = () => {
    syncGraph();
    const cur = cb.getEdits().hsl[activeBand];
    const spec = channelSpec(activeBand);
    const activeHex = getActiveDotHex();
    richWheel?.updateConfig({ value: cur.saturation, dotColor: activeHex });
    lumWheel?.updateConfig({ value: cur.luminance, dotColor: activeHex });
    hueWheel?.updateConfig({ value: cur.hue, dotColor: activeHex });
    richWheel?.setActive(activeParam === 'sat');
    lumWheel?.setActive(activeParam === 'lum');
    hueWheel?.setActive(activeParam === 'hue');
    if (padHandle) {
      padHandle.setTitle(PLURAL_BAND[activeBand]);
      padHandle.setHue(cur.targetHue ?? spec.hueDeg);
      padHandle.setValues(cur.saturation, cur.luminance);
    }
    wheelsHandle?.syncValues();
  };

  const renderPrimary = () => {
    const ch = cb.getEdits().hsl[activeBand];
    const activeHex = getActiveDotHex();
    const stack = document.createElement('div');
    stack.className = 'oms-hwheel-stack';

    richWheel = createHorizontalWheel({
      label: 'Richness',
      icon: ICONS.droplet,
      dotColor: activeHex,
      min: -100,
      max: 100,
      step: 5,
      defaultValue: 0,
      value: ch.saturation,
      displayScale: 1,
      tickStep: 20,
      minorTicks: 1,
      majorPx: 38,
      signed: true,
      onFocus: () => {
        activeParam = 'sat';
        cb.onActiveChange(activeBand, activeParam);
        richWheel?.setActive(true);
        lumWheel?.setActive(false);
        hueWheel?.setActive(false);
      },
      onInput: (val) => {
        activeParam = 'sat';
        cb.onActiveChange(activeBand, activeParam);
        updateChannel({ saturation: val }, true);
        if (padHandle) {
          const latest = cb.getEdits().hsl[activeBand];
          padHandle.setValues(latest.saturation, latest.luminance);
        }
        syncGraph();
      },
      onCommit: (val) => {
        activeParam = 'sat';
        cb.onActiveChange(activeBand, activeParam);
        updateChannel({ saturation: val }, false, `${channelSpec(activeBand).label} Richness ${fmtDialValue(val, 1, true)}`);
        if (padHandle) {
          const latest = cb.getEdits().hsl[activeBand];
          padHandle.setValues(latest.saturation, latest.luminance);
        }
        syncGraph();
      },
    });

    lumWheel = createHorizontalWheel({
      label: 'Brightness',
      icon: ICONS.sunSm,
      dotColor: activeHex,
      min: -100,
      max: 100,
      step: 5,
      defaultValue: 0,
      value: ch.luminance,
      displayScale: 1,
      tickStep: 20,
      minorTicks: 1,
      majorPx: 38,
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
        if (padHandle) {
          const latest = cb.getEdits().hsl[activeBand];
          padHandle.setValues(latest.saturation, latest.luminance);
        }
        syncGraph();
      },
      onCommit: (val) => {
        activeParam = 'lum';
        cb.onActiveChange(activeBand, activeParam);
        updateChannel({ luminance: val }, false, `${channelSpec(activeBand).label} Brightness ${fmtDialValue(val, 1, true)}`);
        if (padHandle) {
          const latest = cb.getEdits().hsl[activeBand];
          padHandle.setValues(latest.saturation, latest.luminance);
        }
        syncGraph();
      },
    });

    hueWheel = createHorizontalWheel({
      label: 'Hue',
      icon: ICONS.huePie,
      dotColor: activeHex,
      min: -50,
      max: 50,
      step: 2.5,
      defaultValue: 0,
      value: ch.hue,
      displayScale: 0.5,
      tickStep: 20,
      minorTicks: 1,
      majorPx: 38,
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
        syncGraph();
      },
      onCommit: (val) => {
        activeParam = 'hue';
        cb.onActiveChange(activeBand, activeParam);
        updateChannel({ hue: val }, false, `${channelSpec(activeBand).label} Hue ${fmtDialValue(val, 0.5, true)}`);
        syncGraph();
      },
    });

    stack.append(richWheel.el, lumWheel.el, hueWheel.el);
    body.appendChild(stack);
  };

  const renderPro = () => {
    if (proTab === 'wheels') {
      wheelsHandle = createWheelsPanel(cb.getEdits, cb.onWheelsChange);
      body.appendChild(wheelsHandle.el);
      return;
    }

    const spec = channelSpec(activeBand);
    rangeWheel = createHorizontalWheel({
      label: 'Range',
      icon: ICONS.sliders,
      dotColor: getActiveDotHex(),
      min: 14,
      max: 60,
      step: 1,
      defaultValue: spec.defaultRange,
      value: cb.getEdits().hsl[activeBand].range ?? spec.defaultRange,
      displayScale: 1,
      tickStep: 10,
      minorTicks: 0,
      majorPx: 38,
      signed: false,
      format: (v) => `${Math.round(v)}°`,
      formatTick: (dv) => `${Math.round(dv)}°`,
      onInput: (val) => {
        updateChannel({ range: val }, true);
        syncGraph();
      },
      onCommit: (val) => {
        updateChannel({ range: val }, false, `${channelSpec(activeBand).label} range ${Math.round(val)}°`);
        syncGraph();
      },
    });
    body.appendChild(rangeWheel.el);
  };

  const renderPad = (target: HTMLElement = body) => {
    const spec = channelSpec(activeBand);
    const ch = cb.getEdits().hsl[activeBand];
    padHandle = createTactilePad({
      title: PLURAL_BAND[activeBand],
      theme: 'colour',
      hueDeg: ch.targetHue ?? spec.hueDeg,
      xAxis: {
        min: -100,
        max: 100,
        step: 5,
        defaultValue: 0,
        value: ch.saturation,
        displayScale: 1,
        negLabel: 'Quieter',
        posLabel: 'Richer',
      },
      yAxis: {
        min: -100,
        max: 100,
        step: 5,
        defaultValue: 0,
        value: ch.luminance,
        displayScale: 1,
        negLabel: 'Deeper',
        posLabel: 'Lighter',
      },
      onInput: (sat, lum, dominant) => {
        activeParam = dominant === 'x' ? 'sat' : 'lum';
        cb.onActiveChange(activeBand, activeParam);
        updateChannel({ saturation: sat, luminance: lum }, true);
        richWheel?.setValue(sat);
        lumWheel?.setValue(lum);
        syncGraph();
      },
      onCommit: (sat, lum) => {
        updateChannel(
          { saturation: sat, luminance: lum },
          false,
          `${channelSpec(activeBand).label} ${fmtDialValue(sat, 1, true)} / ${fmtDialValue(lum, 1, true)}`,
        );
        richWheel?.setValue(sat);
        lumWheel?.setValue(lum);
        syncGraph();
      },
    });
    target.appendChild(padHandle.el);
  };

  const clearDockedPad = () => {
    if (cb.dockedPadHost) {
      cb.dockedPadHost.innerHTML = '';
      cb.dockedPadHost.hidden = true;
    }
  };

  const disposeBody = () => {
    padHandle?.dispose();
    padHandle = null;
    clearDockedPad();
    richWheel = null;
    lumWheel = null;
    hueWheel = null;
    rangeWheel = null;
    wheelsHandle = null;
    body.innerHTML = '';
  };

  const renderBody = () => {
    disposeBody();
    const dockMode = Boolean(cb.canDockPad?.() && cb.dockedPadHost);
    topRow.classList.toggle('is-pro-mode', Boolean(proTab));
    if (proTab) {
      clearDockedPad();
      renderPro();
    } else if (dockMode) {
      renderPrimary();
      if (cb.isDockedPadOpen?.() && cb.dockedPadHost) {
        cb.dockedPadHost.hidden = false;
        renderPad(cb.dockedPadHost);
      } else {
        clearDockedPad();
      }
    } else if (cb.getPadMode()) {
      renderPad(body);
    } else {
      renderPrimary();
    }
    syncAll();
  };

  proBackBtn.addEventListener('click', () => {
    proTab = null;
    renderBody();
  });

  padBtn.addEventListener('click', () => {
    if (proTab) proTab = null;
    if (cb.canDockPad?.() && cb.dockedPadHost) cb.onToggleDockedPad?.();
    else cb.onTogglePadMode();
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
    setProMode(tab: ColourProTab | null) {
      proTab = tab;
      renderBody();
    },
    syncValues: syncAll,
    dispose: disposeBody,
  };
}
