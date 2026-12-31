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
import type {
  ColorCopyGrade,
  ColorWheels,
  EditState,
  HslChannelId,
  HslChannelValue,
  PhotoRecord,
} from '../../engine/types.ts';
import { ICONS } from '../icons.ts';
import { DIAL_MAJOR_PX, DIAL_PRESETS, createHorizontalWheel, fmtDialValue, type TactileDialHandle } from '../tactile-dial.ts';
import { createTactilePad, syncPadToggleBtn, type TactilePadHandle } from '../tactile-pad.ts';
import {
  createColorMatchPanel,
  formatColorMatchSummary,
  type ColorMatchPanelHandle,
} from './color-match-panel.ts';
import { createWheelsPanel, type WheelsPanelHandle } from './wheels-panel.ts';

export type ColourParamKey = 'sat' | 'lum' | 'hue';
export type ColourTab = 'hsl' | 'wheels' | 'match';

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
  return isHslModified(e) || isWheelsModified(e.wheels) || e.colorCopy.active;
}

export interface ColourPanelCallbacks {
  currentPhotoId: string;
  getLibrary: () => PhotoRecord[];
  getEdits: () => EditState;
  getHistogram: () => number[];
  getActiveBand: () => HslChannelId;
  getActiveParam: () => ColourParamKey;
  getPadMode: () => boolean;
  initialTab?: ColourTab;
  onTogglePadMode: () => void;
  dockedPadHost?: HTMLElement | null;
  canDockPad?: () => boolean;
  isDockedPadOpen?: () => boolean;
  onToggleDockedPad?: () => void;
  onActiveChange: (band: HslChannelId, param: ColourParamKey) => void;
  onPatch: (patch: Partial<EditState>, coarse?: boolean, commitLabel?: string) => void;
  onWheelsChange: (next: ColorWheels, commitLabel?: string) => void;
  onColorCopyChange: (grade: ColorCopyGrade, commitLabel?: string) => void;
  onResetAllColour: () => void;
  onNotify?: (msg: string) => void;
}

export interface ColourPanelHandle {
  el: HTMLElement;
  syncFromSample: (bandId: HslChannelId) => void;
  setTab: (tab: ColourTab) => void;
  syncValues: () => void;
  dispose: () => void;
}

/**
 * Revamped Colour panel with unified HSL | Wheels | Match inline tabs + Global Colour Reset:
 * - Header: segmented [HSL | Wheels | Match] with modified dots, Global Reset button, and Magic Pad toggle (HSL only).
 * - HSL tab: optional active Color Match banner chip, live 64-bar Hue Spectrum Color Graph + 8-zone quick-tap bar, 3 cylindrical horizontal wheels (Richness, Brightness, Hue) or 2D Pad.
 * - Wheels tab: 3-way lift/gamma/gain color wheel + Luma wheel with layered Color Match caption.
 * - Match tab: device photo picker ("My photo") + library reference strip + 5-cell live signature breakdown + Match Strength wheel.
 */
export function createColourPanel(cb: ColourPanelCallbacks): ColourPanelHandle {
  const el = document.createElement('div');
  el.className = 'oms-tool-panel oms-colour-panel';

  let activeBand: HslChannelId = cb.getActiveBand();
  let activeParam: ColourParamKey = cb.getActiveParam();
  let activeTab: ColourTab = cb.initialTab ?? 'hsl';

  // Unified top header row
  const head = document.createElement('div');
  head.className = 'oms-panel-head oms-colour-head oms-fade-on-scrub';

  const seg = document.createElement('div');
  seg.className = 'oms-seg-pill';
  seg.setAttribute('role', 'tablist');
  seg.setAttribute('aria-label', 'Colour mode');

  const tabDefs: readonly { id: ColourTab; label: string }[] = [
    { id: 'hsl', label: 'HSL' },
    { id: 'wheels', label: 'Wheels' },
    { id: 'match', label: 'Match' },
  ];
  const tabBtns = new Map<ColourTab, HTMLButtonElement>();
  for (const td of tabDefs) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'oms-seg-opt';
    b.dataset.colourTab = td.id;
    b.setAttribute('role', 'tab');
    b.innerHTML = `<span>${td.label}</span><i class="oms-seg-dot" aria-hidden="true"></i>`;
    b.addEventListener('click', () => {
      if (activeTab === td.id) return;
      activeTab = td.id;
      renderBody();
    });
    seg.appendChild(b);
    tabBtns.set(td.id, b);
  }

  const headR = document.createElement('div');
  headR.className = 'oms-panel-head-r';

  const globalResetBtn = document.createElement('button');
  globalResetBtn.type = 'button';
  globalResetBtn.className = 'oms-inline-reset';
  globalResetBtn.dataset.colourReset = 'all';
  globalResetBtn.setAttribute('aria-label', 'Reset all colour edits');
  globalResetBtn.title = 'Reset HSL, Wheels & Match';
  globalResetBtn.innerHTML = ICONS.resetSmall;
  globalResetBtn.hidden = true;
  globalResetBtn.addEventListener('click', () => {
    cb.onResetAllColour();
    syncAll();
  });

  const padBtn = document.createElement('button');
  padBtn.type = 'button';
  padBtn.className = 'oms-circle-icon-btn oms-pad-toggle';
  padBtn.setAttribute('data-pad-toggle', 'colour');

  headR.append(globalResetBtn, padBtn);
  head.append(seg, headR);

  // Compact banner chip shown inside HSL when Color Match is active
  const matchBanner = document.createElement('button');
  matchBanner.type = 'button';
  matchBanner.className = 'oms-cc-banner oms-fade-on-scrub';
  matchBanner.hidden = true;
  matchBanner.title = 'Inspect or adjust Color Match';
  const mbLeft = document.createElement('span');
  mbLeft.className = 'oms-cc-banner-l';
  const mbDotS = document.createElement('i');
  mbDotS.className = 'oms-cc-banner-dot';
  const mbDotM = document.createElement('i');
  mbDotM.className = 'oms-cc-banner-dot';
  const mbDotH = document.createElement('i');
  mbDotH.className = 'oms-cc-banner-dot';
  const mbText = document.createElement('span');
  mbText.className = 'oms-cc-banner-txt';
  mbLeft.append(mbDotS, mbDotM, mbDotH, mbText);
  const mbRight = document.createElement('span');
  mbRight.className = 'oms-cc-banner-r tabular-nums';
  matchBanner.append(mbLeft, mbRight);
  matchBanner.addEventListener('click', () => {
    activeTab = 'match';
    renderBody();
  });

  // Compact live 64-bar Photo Hue Spectrum Color Graph
  const graphWrap = document.createElement('div');
  graphWrap.className = 'oms-colour-graph oms-fade-on-scrub';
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

  const body = document.createElement('div');
  body.className = 'oms-colour-body';

  el.append(head, matchBanner, graphWrap, body);

  let richWheel: TactileDialHandle | null = null;
  let lumWheel: TactileDialHandle | null = null;
  let hueWheel: TactileDialHandle | null = null;
  let padHandle: TactilePadHandle | null = null;
  let wheelsHandle: WheelsPanelHandle | null = null;
  let matchHandle: ColorMatchPanelHandle | null = null;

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
      cb.onPatch({ hsl: createDefaultHsl(), pointColor: createDefaultPointColor() }, false, 'Reset HSL');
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

  const syncChromeAndHeader = () => {
    const e = cb.getEdits();
    const hslMod = isHslModified(e);
    const wheelsMod = isWheelsModified(e.wheels);
    const matchMod = e.colorCopy.active;

    for (const td of tabDefs) {
      const b = tabBtns.get(td.id)!;
      const on = activeTab === td.id;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-selected', String(on));
      const mod = td.id === 'hsl' ? hslMod : td.id === 'wheels' ? wheelsMod : matchMod;
      b.classList.toggle('is-mod', mod);
    }

    globalResetBtn.hidden = !(hslMod || wheelsMod || matchMod);

    const dockMode = Boolean(cb.canDockPad?.() && cb.dockedPadHost);
    const isPad = activeTab === 'hsl' && (dockMode ? Boolean(cb.isDockedPadOpen?.()) : cb.getPadMode());
    padBtn.hidden = activeTab !== 'hsl';
    syncPadToggleBtn(padBtn, { isPad, dockMode, dialsIcon: 'dials' });

    const showBanner = activeTab === 'hsl' && matchMod;
    matchBanner.hidden = !showBanner;
    if (showBanner) {
      const sum = formatColorMatchSummary(e.colorCopy);
      mbDotS.style.background = sum.shadowSwatch;
      mbDotM.style.background = sum.midSwatch;
      mbDotH.style.background = sum.highSwatch;
      mbText.textContent = `Match: ${e.colorCopy.sourceName} · ${Math.round(e.colorCopy.strength)}%`;
      mbRight.textContent = `Con ${sum.contrastLabel} · Sat ${sum.satLabel}`;
    }

    graphWrap.hidden = activeTab !== 'hsl';
  };

  const syncGraph = () => {
    syncChromeAndHeader();
    if (activeTab !== 'hsl') return;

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
    matchHandle?.syncValues();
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
      ...DIAL_PRESETS.signed100,
      value: ch.saturation,
      majorPx: DIAL_MAJOR_PX.horizontal,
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
      ...DIAL_PRESETS.signed100,
      value: ch.luminance,
      majorPx: DIAL_MAJOR_PX.horizontal,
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
      ...DIAL_PRESETS.hueShift,
      value: ch.hue,
      majorPx: DIAL_MAJOR_PX.horizontal,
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
    wheelsHandle = null;
    matchHandle?.dispose();
    matchHandle = null;
    body.innerHTML = '';
  };

  const renderBody = () => {
    disposeBody();
    const dockMode = Boolean(cb.canDockPad?.() && cb.dockedPadHost);
    if (activeTab === 'wheels') {
      clearDockedPad();
      wheelsHandle = createWheelsPanel(cb.getEdits, (next, commitLabel) => {
        cb.onWheelsChange(next, commitLabel);
        syncChromeAndHeader();
      });
      body.appendChild(wheelsHandle.el);
    } else if (activeTab === 'match') {
      clearDockedPad();
      matchHandle = createColorMatchPanel({
        currentPhotoId: cb.currentPhotoId,
        getEdits: cb.getEdits,
        getLibrary: cb.getLibrary,
        onChange: (grade, commitLabel) => {
          cb.onColorCopyChange(grade, commitLabel);
          syncChromeAndHeader();
        },
        onNotify: cb.onNotify,
      });
      body.appendChild(matchHandle.el);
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

  padBtn.addEventListener('click', () => {
    if (activeTab !== 'hsl') activeTab = 'hsl';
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
      if (activeTab !== 'hsl') {
        activeTab = 'hsl';
        renderBody();
        return;
      }
      syncAll();
    },
    setTab(tab: ColourTab) {
      activeTab = tab;
      renderBody();
    },
    syncValues: syncAll,
    dispose: disposeBody,
  };
}
