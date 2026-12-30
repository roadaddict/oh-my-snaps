import { autoEnhanceParams } from '../../ts/color/auto-enhance.ts';
import {
  clamp,
  createDefaultCurves,
  isAnyCurveModified,
} from '../../engine/edit-math.ts';
import type { EditState, HealSpot, HistogramData, MaskLayer } from '../../engine/types.ts';
import { createHistogramView, type HistogramViewHandle } from '../histogram-view.ts';
import { ICONS } from '../icons.ts';
import { createDrumRail, createHorizontalWheel, createVerticalDrum, fmtDialValue, type TactileDialHandle } from '../tactile-dial.ts';
import { createTactilePad, type TactilePadHandle } from '../tactile-pad.ts';
import { createCurvesPanel, type CurvesPanelHandle } from './curves-panel.ts';
import { createHealPanel, type HealPanelState } from './heal-panel.ts';

export type FixMode = 'whole' | 'spot';
export type WholeProTab = 'detail' | 'curves' | 'heal';

export interface FixPanelState {
  mode: FixMode;
  expanded: boolean;
  padMode: boolean;
  wholeProTab: WholeProTab;
  selectedMaskId: string | null;
  showMaskOverlay: boolean;
  activeParamKey: FixDrumKey;
  autoAppliedSnapshot: Partial<EditState> | null;
}

export type FixDrumKey = 'light' | 'contrast' | 'warmth' | 'highlights' | 'shadows' | 'colour';

const lerp = (a: number, b: number, t: number) => a + (b - a) * Math.max(0, Math.min(1, t));
const mixHex = (c1: [number, number, number], c2: [number, number, number], t: number) => {
  const k = Math.max(0, Math.min(1, t));
  return `rgb(${Math.round(lerp(c1[0], c2[0], k))}, ${Math.round(lerp(c1[1], c2[1], k))}, ${Math.round(lerp(c1[2], c2[2], k))})`;
};

interface DrumSpec {
  key: FixDrumKey;
  label: string;
  icon: string;
  dotColor: string;
  dotColorForValue?: (dv: number) => string;
  min: number;
  max: number;
  step: number;
  defaultValue: number;
  displayScale: number;
  tickStep: number;
  signed: boolean;
  minorTicks: number;
  editField: 'exposure' | 'contrast' | 'temperature' | 'highlights' | 'shadows' | 'saturation';
}

const FIX_DRUMS: readonly DrumSpec[] = [
  { key: 'light', label: 'Light', icon: ICONS.sunSm, dotColor: '#E8E3D8', dotColorForValue: (dv) => mixHex([112, 115, 124], [244, 238, 224], (dv + 100) / 200), min: -2, max: 2, step: 0.1, defaultValue: 0, displayScale: 0.02, tickStep: 20, signed: true, minorTicks: 1, editField: 'exposure' },
  { key: 'contrast', label: 'Contrast', icon: ICONS.contrast, dotColor: '#B9BCC4', dotColorForValue: (dv) => mixHex([96, 102, 114], [234, 236, 242], (dv + 100) / 200), min: -100, max: 100, step: 5, defaultValue: 0, displayScale: 1, tickStep: 20, signed: true, minorTicks: 1, editField: 'contrast' },
  { key: 'warmth', label: 'Warmth', icon: ICONS.warmth, dotColor: '#E09A58', dotColorForValue: (dv) => (dv < 0 ? mixHex([200, 204, 212], [92, 168, 246], -dv / 100) : mixHex([200, 204, 212], [242, 138, 56], dv / 100)), min: -100, max: 100, step: 5, defaultValue: 0, displayScale: 1, tickStep: 20, signed: true, minorTicks: 1, editField: 'temperature' },
  { key: 'highlights', label: 'Highlights', icon: ICONS.highlights, dotColor: '#EAE6DC', dotColorForValue: (dv) => mixHex([114, 116, 124], [248, 243, 230], (dv + 100) / 200), min: -100, max: 100, step: 5, defaultValue: 0, displayScale: 1, tickStep: 20, signed: true, minorTicks: 1, editField: 'highlights' },
  { key: 'shadows', label: 'Shadows', icon: ICONS.shadows, dotColor: '#7F8694', dotColorForValue: (dv) => mixHex([82, 92, 112], [214, 220, 232], (dv + 100) / 200), min: -100, max: 100, step: 5, defaultValue: 0, displayScale: 1, tickStep: 20, signed: true, minorTicks: 1, editField: 'shadows' },
  { key: 'colour', label: 'Colour', icon: ICONS.rgbVenn, dotColor: '#D67C6E', dotColorForValue: (dv) => mixHex([116, 118, 124], [232, 118, 102], (dv + 100) / 200), min: -100, max: 100, step: 5, defaultValue: 0, displayScale: 1, tickStep: 20, signed: true, minorTicks: 1, editField: 'saturation' },
];

const TONE_EXTRA = [
  { key: 'whites' as const, label: 'Whites', icon: ICONS.highlights, dotColor: '#F2F1EC', dotColorForValue: (dv: number) => mixHex([118, 120, 126], [248, 247, 242], (dv + 100) / 200), min: -100, max: 100, step: 5, defaultValue: 0, displayScale: 1 },
  { key: 'blacks' as const, label: 'Blacks', icon: ICONS.shadows, dotColor: '#6E7480', dotColorForValue: (dv: number) => mixHex([72, 78, 92], [202, 206, 214], (dv + 100) / 200), min: -100, max: 100, step: 5, defaultValue: 0, displayScale: 1 },
  { key: 'tint' as const, label: 'Tint', icon: ICONS.droplet, dotColor: '#C98BB8', dotColorForValue: (dv: number) => (dv < 0 ? mixHex([200, 204, 212], [84, 198, 140], -dv / 100) : mixHex([200, 204, 212], [224, 108, 190], dv / 100)), min: -100, max: 100, step: 5, defaultValue: 0, displayScale: 1 },
  { key: 'vibrance' as const, label: 'Vibrance', icon: ICONS.sparkle, dotColor: '#6AB8D4', dotColorForValue: (dv: number) => mixHex([116, 122, 130], [92, 188, 224], (dv + 100) / 200), min: -100, max: 100, step: 5, defaultValue: 0, displayScale: 1 },
  { key: 'skinTone' as const, label: 'Skin', icon: ICONS.sunSm, dotColor: '#D9A07E', dotColorForValue: (dv: number) => mixHex([132, 122, 116], [226, 160, 120], (dv + 100) / 200), min: -100, max: 100, step: 5, defaultValue: 0, displayScale: 1 },
];

const DETAIL_EXTRA = [
  { key: 'clarity' as const, label: 'Clarity', icon: ICONS.contrast, dotColor: '#C4C8D0', dotColorForValue: (dv: number) => mixHex([100, 104, 112], [228, 232, 238], (dv + 100) / 200), min: -100, max: 100, step: 5, defaultValue: 0, displayScale: 1, signed: true },
  { key: 'dehaze' as const, label: 'Dehaze', icon: ICONS.fade, dotColor: '#8CA4C2', dotColorForValue: (dv: number) => mixHex([112, 124, 142], [202, 214, 232], (dv + 100) / 200), min: -100, max: 100, step: 5, defaultValue: 0, displayScale: 1, signed: true },
  { key: 'sharpen' as const, label: 'Sharpen', icon: ICONS.highlights, dotColor: '#E4E5EA', dotColorForValue: (dv: number) => mixHex([108, 112, 120], [240, 241, 245], dv / 100), min: 0, max: 100, step: 5, defaultValue: 0, displayScale: 1, signed: false },
  { key: 'denoise' as const, label: 'Denoise', icon: ICONS.grain, dotColor: '#989FA8', dotColorForValue: (dv: number) => mixHex([96, 100, 108], [210, 214, 222], dv / 100), min: 0, max: 100, step: 5, defaultValue: 0, displayScale: 1, signed: false },
];

export function createCircularRadialMask(
  nx: number,
  ny: number,
  imgW: number,
  imgH: number,
  index: number,
): MaskLayer {
  const ow = Math.max(1, imgW);
  const oh = Math.max(1, imgH);
  const pxR = 0.22 * Math.min(ow, oh);
  return {
    id: `m-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: `Spot ${index}`,
    type: 'radial',
    enabled: true,
    inverted: false,
    x: clamp(nx, 0.06, 0.94),
    y: clamp(ny, 0.06, 0.94),
    radiusX: clamp(pxR / ow, 0.06, 0.85),
    radiusY: clamp(pxR / oh, 0.06, 0.85),
    angle: 0,
    feather: 60,
    brushSize: 40,
    exposure: 0,
    contrast: 0,
    temperature: 0,
    highlights: 0,
    shadows: 0,
    saturation: 0,
  };
}

export function formatSpotPillLabel(mask: MaskLayer | undefined, activeKey: FixDrumKey): string {
  const spec = FIX_DRUMS.find((d) => d.key === activeKey) ?? FIX_DRUMS[0];
  const val = mask ? Number(mask[spec.editField] ?? 0) : 0;
  return `${spec.label} ${fmtDialValue(val, spec.displayScale, true)}`;
}

export function isWholeFixModified(e: EditState): boolean {
  return Boolean(
    e.exposure ||
      e.contrast ||
      e.temperature ||
      e.highlights ||
      e.shadows ||
      e.saturation ||
      e.whites ||
      e.blacks ||
      e.tint ||
      e.vibrance ||
      e.skinTone ||
      e.clarity ||
      e.dehaze ||
      e.sharpen ||
      e.denoise ||
      isAnyCurveModified(e.curves) ||
      e.healSpots.length > 0,
  );
}

export function isFixModified(e: EditState): boolean {
  return isWholeFixModified(e) || e.masks.length > 0;
}

export interface FixPanelCallbacks {
  getEdits: () => EditState;
  getState: () => FixPanelState;
  getHealState: () => HealPanelState;
  getOrientedDims: () => { width: number; height: number };
  getWorkSource: () => HTMLCanvasElement | null;
  getLumaHistogram: () => number[];
  getRgbHistogram: () => HistogramData | null;
  dockedPadHost?: HTMLElement | null;
  canDockPad?: () => boolean;
  isDockedPadOpen?: () => boolean;
  onToggleDockedPad?: () => void;
  onStateChange: (next: Partial<FixPanelState>, rerenderStage?: boolean) => void;
  onHealStateChange: (next: HealPanelState) => void;
  onPatch: (patch: Partial<EditState>, commitLabel?: string) => void;
  onAddMask: (type: 'radial' | 'linear' | 'brush') => void;
  onDeleteSelectedMask: () => void;
  onSpotsChange: (spots: HealSpot[], commitLabel?: string) => void;
  onNotify: (msg: string) => void;
}

export interface FixPanelHandle {
  el: HTMLElement;
  syncValues: () => void;
  setHistogram: (hist: HistogramData | null) => void;
  refreshHealCount: () => void;
  dispose: () => void;
}

function sampleSourceRgba(src: HTMLCanvasElement, max = 128): Uint8ClampedArray | null {
  const sc = Math.min(1, max / Math.max(src.width, src.height));
  const w = Math.max(1, Math.round(src.width * sc));
  const h = Math.max(1, Math.round(src.height * sc));
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(src, 0, 0, w, h);
  return ctx.getImageData(0, 0, w, h).data;
}

export function createFixPanel(cb: FixPanelCallbacks): FixPanelHandle {
  const el = document.createElement('div');
  el.className = 'oms-tool-panel oms-fix-panel';

  const head = document.createElement('div');
  head.className = 'oms-panel-head oms-fade-on-scrub';

  const proBackBtn = document.createElement('button');
  proBackBtn.type = 'button';
  proBackBtn.className = 'oms-pro-back-pill';
  proBackBtn.dataset.proBack = 'fix';
  proBackBtn.innerHTML = `${ICONS.back}<span>Light</span>`;
  proBackBtn.hidden = true;

  const proSubNav = document.createElement('div');
  proSubNav.className = 'oms-sub-nav oms-pro-inline-nav no-scrollbar oms-fade-on-scrub';
  proSubNav.hidden = true;
  const proTabBtns = new Map<WholeProTab, HTMLButtonElement>();
  const proTabs: { id: WholeProTab; label: string }[] = [
    { id: 'detail', label: 'Detail' },
    { id: 'curves', label: 'Curves' },
    { id: 'heal', label: 'Heal' },
  ];
  for (const t of proTabs) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'oms-sub-pill';
    b.dataset.wholePro = t.id;
    b.textContent = t.label;
    b.addEventListener('click', () => {
      cb.onStateChange({ wholeProTab: t.id }, true);
      renderBody();
    });
    proSubNav.appendChild(b);
    proTabBtns.set(t.id, b);
  }

  const seg = document.createElement('div');
  seg.className = 'oms-seg-pill';
  seg.setAttribute('role', 'tablist');
  const wholeBtn = document.createElement('button');
  wholeBtn.type = 'button';
  wholeBtn.className = 'oms-seg-opt';
  wholeBtn.dataset.fixMode = 'whole';
  wholeBtn.textContent = 'Whole photo';
  const spotBtn = document.createElement('button');
  spotBtn.type = 'button';
  spotBtn.className = 'oms-seg-opt';
  spotBtn.dataset.fixMode = 'spot';
  spotBtn.textContent = 'Spot';
  seg.append(wholeBtn, spotBtn);

  const headR = document.createElement('div');
  headR.className = 'oms-panel-head-r';

  const autoBtn = document.createElement('button');
  autoBtn.type = 'button';
  autoBtn.className = 'oms-pill-btn oms-auto-btn';
  autoBtn.textContent = 'Auto';

  const resetBtn = document.createElement('button');
  resetBtn.type = 'button';
  resetBtn.className = 'oms-inline-reset';
  resetBtn.setAttribute('aria-label', 'Reset whole photo adjustments');
  resetBtn.innerHTML = ICONS.resetSmall;

  let spotMenuOpen = false;
  const addSpotBtn = document.createElement('button');
  addSpotBtn.type = 'button';
  addSpotBtn.className = 'oms-circle-icon-btn oms-spot-add-btn';
  addSpotBtn.dataset.spotAdd = '1';
  addSpotBtn.setAttribute('aria-label', 'Add or configure spot');
  addSpotBtn.setAttribute('aria-haspopup', 'menu');
  addSpotBtn.setAttribute('aria-expanded', 'false');
  addSpotBtn.innerHTML = ICONS.plus;

  const spotMenu = document.createElement('div');
  spotMenu.className = 'oms-popover-menu';
  spotMenu.setAttribute('role', 'menu');
  spotMenu.hidden = true;
  document.body.appendChild(spotMenu);

  const delSpotBtn = document.createElement('button');
  delSpotBtn.type = 'button';
  delSpotBtn.className = 'oms-circle-icon-btn oms-spot-del-btn';
  delSpotBtn.setAttribute('aria-label', 'Delete active spot');
  delSpotBtn.innerHTML = ICONS.trash;

  const padBtn = document.createElement('button');
  padBtn.type = 'button';
  padBtn.className = 'oms-circle-icon-btn oms-pad-toggle';
  padBtn.setAttribute('data-pad-toggle', 'fix');

  const spotBarEl = document.createElement('div');
  spotBarEl.className = 'oms-spot-bar oms-spot-bar-inline no-scrollbar oms-fade-on-scrub';
  spotBarEl.hidden = true;

  headR.append(autoBtn, resetBtn, addSpotBtn, delSpotBtn, padBtn);
  head.append(proBackBtn, proSubNav, seg, spotBarEl, headR);

  const positionSpotMenu = () => {
    const r = addSpotBtn.getBoundingClientRect();
    spotMenu.style.right = `${Math.max(12, window.innerWidth - r.right)}px`;
    spotMenu.style.bottom = `${Math.max(12, window.innerHeight - r.top + 8)}px`;
    spotMenu.style.top = 'auto';
    spotMenu.style.left = 'auto';
  };

  const closeSpotMenu = () => {
    if (!spotMenuOpen) return;
    spotMenuOpen = false;
    spotMenu.hidden = true;
    addSpotBtn.setAttribute('aria-expanded', 'false');
    addSpotBtn.classList.remove('is-on');
  };

  const onSpotDocClick = (e: MouseEvent) => {
    const t = e.target as Node;
    if (spotMenuOpen && !addSpotBtn.contains(t) && !spotMenu.contains(t)) closeSpotMenu();
  };
  const onSpotDocKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && spotMenuOpen) closeSpotMenu();
  };
  const onSpotWinResize = () => {
    if (spotMenuOpen) closeSpotMenu();
  };
  document.addEventListener('click', onSpotDocClick);
  document.addEventListener('keydown', onSpotDocKey);
  window.addEventListener('resize', onSpotWinResize);

  const body = document.createElement('div');
  body.className = 'oms-fix-body';

  el.append(head, body);

  let primaryDrums: { spec: DrumSpec; handle: TactileDialHandle }[] = [];
  let extraDrums: { field: keyof EditState; handle: TactileDialHandle }[] = [];
  let drumRailHandle: { wrap: HTMLElement; rail: HTMLElement; dispose: () => void } | null = null;
  let curvesHandle: CurvesPanelHandle | null = null;
  let healHandle: { el: HTMLElement; refreshCount: () => void } | null = null;
  let featherWheel: TactileDialHandle | null = null;
  let brushWheel: TactileDialHandle | null = null;
  let padHandle: TactilePadHandle | null = null;
  let histHandle: HistogramViewHandle | null = null;
  let lastMaskSig = '';

  const clearDockedPad = () => {
    if (cb.dockedPadHost) {
      cb.dockedPadHost.innerHTML = '';
      cb.dockedPadHost.hidden = true;
    }
  };

  const disposeBody = () => {
    curvesHandle?.dispose();
    curvesHandle = null;
    drumRailHandle?.dispose();
    drumRailHandle = null;
    healHandle = null;
    padHandle?.dispose();
    padHandle = null;
    clearDockedPad();
    histHandle?.dispose();
    histHandle = null;
    primaryDrums = [];
    extraDrums = [];
    featherWheel = null;
    brushWheel = null;
    lastMaskSig = '';
    body.innerHTML = '';
  };

  const getSelectedMask = (): MaskLayer | undefined => {
    const st = cb.getState();
    const masks = cb.getEdits().masks;
    return masks.find((m) => m.id === st.selectedMaskId) ?? masks[0];
  };

  const buildSpotMenu = () => {
    const edits = cb.getEdits();
    const st = cb.getState();
    const cur = getSelectedMask();
    const maxHit = edits.masks.length >= 8;
    spotMenu.innerHTML = `
      <button type="button" class="oms-popover-item" role="menuitem" data-add-mask="radial"${maxHit ? ' disabled' : ''}>
        <span class="oms-popover-item-txt"><strong>Add Radial Spot</strong><small>Circular focus zone</small></span>
      </button>
      <button type="button" class="oms-popover-item" role="menuitem" data-add-mask="linear"${maxHit ? ' disabled' : ''}>
        <span class="oms-popover-item-txt"><strong>Add Linear Gradient</strong><small>Directional falloff</small></span>
      </button>
      <button type="button" class="oms-popover-item" role="menuitem" data-add-mask="brush"${maxHit ? ' disabled' : ''}>
        <span class="oms-popover-item-txt"><strong>Add Brush Mask</strong><small>Freehand paint</small></span>
      </button>
      <div class="oms-popover-divider" role="separator"></div>
      <button type="button" class="oms-popover-item${cur?.inverted ? ' is-active' : ''}" role="menuitemcheckbox" aria-checked="${Boolean(cur?.inverted)}" data-mask-act="invert"${cur ? '' : ' disabled'}>
        <span class="oms-popover-item-txt"><strong>Invert mask</strong></span>
        <span class="oms-popover-check">${ICONS.check}</span>
      </button>
      <button type="button" class="oms-popover-item${st.showMaskOverlay ? ' is-active' : ''}" role="menuitemcheckbox" aria-checked="${st.showMaskOverlay}" data-mask-act="overlay">
        <span class="oms-popover-item-txt"><strong>Show overlay</strong></span>
        <span class="oms-popover-check">${ICONS.check}</span>
      </button>
      <button type="button" class="oms-popover-item" role="menuitem" data-spot-more="1"${cur ? '' : ' disabled'}>
        <span class="oms-popover-item-txt"><strong>Feather &amp; Brush…</strong></span>
      </button>`;
  };

  spotMenu.addEventListener('click', (e) => {
    e.stopPropagation();
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button');
    if (!btn || btn.disabled) return;
    const addType = btn.dataset.addMask as 'radial' | 'linear' | 'brush' | undefined;
    const act = btn.dataset.maskAct;
    const more = btn.dataset.spotMore;
    closeSpotMenu();
    if (addType) {
      cb.onAddMask(addType);
      renderBody();
      return;
    }
    const cur = getSelectedMask();
    if (act === 'invert' && cur) {
      cb.onPatch(
        {
          masks: cb.getEdits().masks.map((m) =>
            m.id === cur.id ? { ...m, inverted: !m.inverted } : m,
          ),
        },
        cur.inverted ? 'Uninvert spot' : 'Invert spot',
      );
      renderBody();
      return;
    }
    if (act === 'overlay') {
      cb.onStateChange({ showMaskOverlay: !cb.getState().showMaskOverlay }, true);
      syncHeader();
      return;
    }
    if (more) {
      cb.onStateChange({ expanded: true, padMode: false }, true);
      renderBody();
    }
  });

  const isDockMode = () => Boolean(cb.canDockPad?.() && cb.dockedPadHost);

  const syncHeader = () => {
    const st = cb.getState();
    const edits = cb.getEdits();
    const isSpot = st.mode === 'spot';
    const dockMode = isDockMode();
    const isPad = (dockMode ? Boolean(cb.isDockedPadOpen?.()) : st.padMode) && !st.expanded;
    const isExp = st.expanded;

    proBackBtn.hidden = !isExp;
    proBackBtn.innerHTML = `${ICONS.back}<span>${isSpot ? 'Spot' : 'Light'}</span>`;
    proSubNav.hidden = !(isExp && !isSpot);
    head.classList.toggle('is-pro-inline', isExp && !isSpot);
    if (isExp && !isSpot) {
      const curTab: WholeProTab = st.wholeProTab === 'detail' || st.wholeProTab === 'heal' ? st.wholeProTab : 'curves';
      for (const [id, b] of proTabBtns) {
        b.classList.toggle('is-active', id === curTab);
      }
    }
    seg.hidden = isExp;

    wholeBtn.classList.toggle('is-active', !isSpot);
    wholeBtn.setAttribute('aria-selected', String(!isSpot));
    spotBtn.classList.toggle('is-active', isSpot);
    spotBtn.setAttribute('aria-selected', String(isSpot));
    const hasMultiSpots = isSpot && !isExp && edits.masks.length > 1;
    head.classList.toggle('is-spot-multi', hasMultiSpots);
    wholeBtn.textContent = hasMultiSpots ? 'Whole' : 'Whole photo';
    spotBarEl.hidden = !hasMultiSpots;

    autoBtn.hidden = isSpot || isExp;
    autoBtn.classList.toggle('is-on', Boolean(st.autoAppliedSnapshot));
    resetBtn.hidden = isSpot || isExp || !isWholeFixModified(edits);
    addSpotBtn.hidden = !isSpot || isExp;
    addSpotBtn.classList.toggle('is-on', spotMenuOpen);
    addSpotBtn.setAttribute('aria-expanded', String(spotMenuOpen));
    delSpotBtn.hidden = !isSpot || edits.masks.length === 0 || isExp;
    padBtn.hidden = isExp;
    padBtn.innerHTML = dockMode ? ICONS.padDots : (isPad ? ICONS.drumsToggle : ICONS.padDots);
    padBtn.setAttribute(
      'aria-label',
      dockMode
        ? (isPad ? 'Hide Magic Pad' : 'Show Magic Pad')
        : (isPad ? 'Switch to Dials mode' : 'Switch to Pad mode'),
    );
    padBtn.classList.toggle('is-on', isPad);
  };

  const computeMaskSig = () => {
    const st = cb.getState();
    const cur = getSelectedMask();
    return `${st.selectedMaskId ?? ''}|${cb.getEdits().masks.map((m) => `${m.id}:${m.name}:${m.enabled ? 1 : 0}`).join(',')}|${cur?.id ?? ''}`;
  };

  const renderSpotSwitcher = () => {
    const edits = cb.getEdits();
    const st = cb.getState();
    if (st.mode !== 'spot' || st.expanded || edits.masks.length <= 1) {
      spotBarEl.hidden = true;
      spotBarEl.innerHTML = '';
      lastMaskSig = computeMaskSig();
      return;
    }
    const cur = getSelectedMask();
    spotBarEl.hidden = false;
    spotBarEl.innerHTML = '';
    edits.masks.forEach((m, idx) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = `oms-sub-pill${m.id === cur?.id ? ' is-active' : ''}${m.enabled ? '' : ' is-muted'}`;
      chip.dataset.spotChip = m.id;
      chip.textContent = m.name || `Spot ${idx + 1}`;
      chip.addEventListener('click', () => {
        cb.onStateChange({ selectedMaskId: m.id }, true);
        renderBody();
      });
      spotBarEl.appendChild(chip);
    });
    const activeChip = spotBarEl.querySelector<HTMLElement>('.oms-sub-pill.is-active');
    activeChip?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    lastMaskSig = computeMaskSig();
  };

  const desktopMq = typeof window !== 'undefined' ? window.matchMedia('(min-width: 1024px)') : null;
  let isDesktop = desktopMq?.matches ?? false;
  const onDesktopChange = () => {
    const next = desktopMq?.matches ?? false;
    if (next !== isDesktop) {
      isDesktop = next;
      const st = cb.getState();
      if (!st.expanded && (isDockMode() || !st.padMode)) renderBody();
    }
  };
  desktopMq?.addEventListener('change', onDesktopChange);

  const renderPrimaryDrums = () => {
    const st = cb.getState();
    const isSpot = st.mode === 'spot';
    const edits = cb.getEdits();
    const mask = isSpot ? getSelectedMask() : undefined;
    const totalCount = isSpot ? FIX_DRUMS.length : FIX_DRUMS.length + TONE_EXTRA.length;
    const useHorizontal = isDesktop && totalCount > 5;

    if (isDesktop) {
      histHandle = createHistogramView();
      body.appendChild(histHandle.el);
      const cached = cb.getRgbHistogram();
      if (cached) histHandle.setHistogram(cached);
    }

    const items: HTMLElement[] = [];

    for (const spec of FIX_DRUMS) {
      const currentVal = isSpot
        ? Number(mask?.[spec.editField] ?? 0)
        : Number(edits[spec.editField] ?? 0);
      const cfg = {
        label: spec.label,
        icon: spec.icon,
        dotColor: spec.dotColor,
        dotColorForValue: spec.dotColorForValue,
        min: spec.min,
        max: spec.max,
        step: spec.step,
        defaultValue: spec.defaultValue,
        value: currentVal,
        displayScale: spec.displayScale,
        tickStep: spec.tickStep,
        signed: spec.signed,
        minorTicks: spec.minorTicks,
        majorPx: useHorizontal ? 36 : 19,
        allowHorizontalScroll: !isSpot && !useHorizontal,
        onFocus: () => {
          const spotNow = cb.getState().mode === 'spot';
          cb.onStateChange({ activeParamKey: spec.key }, spotNow);
          primaryDrums.forEach((d) => d.handle.setActive(d.spec.key === spec.key));
        },
        onInput: (val: number) => {
          const spotNow = cb.getState().mode === 'spot';
          cb.onStateChange({ activeParamKey: spec.key }, false);
          if (spotNow) {
            const curMask = getSelectedMask();
            if (!curMask) return;
            cb.onPatch({
              masks: cb.getEdits().masks.map((m) =>
                m.id === curMask.id ? { ...m, [spec.editField]: val } : m,
              ),
            });
          } else {
            cb.onPatch({ [spec.editField]: val } as Partial<EditState>);
            if (cb.getState().autoAppliedSnapshot) cb.onStateChange({ autoAppliedSnapshot: null }, false);
          }
          if (padHandle && (spec.key === 'light' || spec.key === 'warmth')) {
            const latestEdits = cb.getEdits();
            const latestMask = spotNow ? getSelectedMask() : undefined;
            padHandle.setValues(
              spotNow ? Number(latestMask?.temperature ?? 0) : latestEdits.temperature,
              spotNow ? Number(latestMask?.exposure ?? 0) : latestEdits.exposure,
            );
          }
          syncHeader();
        },
        onCommit: (val: number) => {
          const spotNow = cb.getState().mode === 'spot';
          const disp = fmtDialValue(val, spec.displayScale, true);
          if (spotNow) {
            const curMask = getSelectedMask();
            if (!curMask) return;
            cb.onPatch(
              {
                masks: cb.getEdits().masks.map((m) =>
                  m.id === curMask.id ? { ...m, [spec.editField]: val } : m,
                ),
              },
              `${curMask.name} ${spec.label} ${disp}`,
            );
          } else {
            cb.onPatch(
              { [spec.editField]: val } as Partial<EditState>,
              `${spec.label} ${disp}`,
            );
          }
          if (padHandle && (spec.key === 'light' || spec.key === 'warmth')) {
            const latestEdits = cb.getEdits();
            const latestMask = spotNow ? getSelectedMask() : undefined;
            padHandle.setValues(
              spotNow ? Number(latestMask?.temperature ?? 0) : latestEdits.temperature,
              spotNow ? Number(latestMask?.exposure ?? 0) : latestEdits.exposure,
            );
          }
          syncHeader();
        },
      };
      const handle = useHorizontal ? createHorizontalWheel(cfg) : createVerticalDrum(cfg);
      handle.el.dataset.fixKey = spec.key;
      handle.setActive(spec.key === st.activeParamKey);
      items.push(handle.el);
      primaryDrums.push({ spec, handle });
    }

    if (isSpot) {
      if (useHorizontal) {
        const stack = document.createElement('div');
        stack.className = 'oms-hwheel-stack is-dense';
        for (const item of items) stack.appendChild(item);
        body.appendChild(stack);
        return;
      }
      const grid = document.createElement('div');
      grid.className = 'oms-vdrum-grid is-cols-6';
      for (const item of items) grid.appendChild(item);
      body.appendChild(grid);
      return;
    }

    // Whole-photo mode appends the 5 Tone dials (Whites, Blacks, Tint, Vibrance, Skin)
    const extraItems: HTMLElement[] = [];
    for (const spec of TONE_EXTRA) {
      const cfg = {
        label: spec.label,
        icon: spec.icon,
        dotColor: spec.dotColor,
        dotColorForValue: spec.dotColorForValue,
        min: spec.min,
        max: spec.max,
        step: spec.step,
        defaultValue: spec.defaultValue,
        value: Number(edits[spec.key]),
        displayScale: spec.displayScale,
        tickStep: 20,
        signed: true,
        minorTicks: 1,
        majorPx: useHorizontal ? 36 : 17,
        allowHorizontalScroll: !useHorizontal,
        onInput: (val: number) => {
          cb.onPatch({ [spec.key]: val } as Partial<EditState>);
          if (cb.getState().autoAppliedSnapshot) cb.onStateChange({ autoAppliedSnapshot: null }, false);
          syncHeader();
        },
        onCommit: (val: number) => {
          cb.onPatch(
            { [spec.key]: val } as Partial<EditState>,
            `${spec.label} ${fmtDialValue(val, 1, true)}`,
          );
          syncHeader();
        },
      };
      const h = useHorizontal ? createHorizontalWheel(cfg) : createVerticalDrum(cfg);
      h.el.dataset.fixKey = spec.key;
      extraItems.push(h.el);
      extraDrums.push({ field: spec.key, handle: h });
    }

    if (useHorizontal) {
      const stack = document.createElement('div');
      stack.className = 'oms-hwheel-stack is-dense';
      for (const item of items) stack.appendChild(item);
      const grp = document.createElement('div');
      grp.className = 'oms-hwheel-group-lbl oms-fade-on-scrub';
      grp.textContent = 'Tone';
      stack.appendChild(grp);
      for (const item of extraItems) stack.appendChild(item);
      body.appendChild(stack);
      return;
    }

    drumRailHandle = createDrumRail([...items, ...extraItems]);
    body.appendChild(drumRailHandle.wrap);
  };

  const renderWholeExpanded = () => {
    const st = cb.getState();
    const edits = cb.getEdits();
    const tab: WholeProTab = st.wholeProTab === 'detail' || st.wholeProTab === 'heal' ? st.wholeProTab : 'curves';

    if (tab === 'detail') {
      const grid = document.createElement('div');
      grid.className = 'oms-vdrum-grid is-cols-4';
      for (const spec of DETAIL_EXTRA) {
        const h = createVerticalDrum({
          label: spec.label,
          icon: spec.icon,
          dotColor: spec.dotColor,
          dotColorForValue: spec.dotColorForValue,
          min: spec.min,
          max: spec.max,
          step: spec.step,
          defaultValue: spec.defaultValue,
          value: Number(edits[spec.key]),
          displayScale: spec.displayScale,
          tickStep: 20,
          signed: spec.signed,
          minorTicks: 1,
          majorPx: 17,
          onInput: (val) => {
            cb.onPatch({ [spec.key]: val } as Partial<EditState>);
            syncHeader();
          },
          onCommit: (val) => {
            cb.onPatch(
              { [spec.key]: val } as Partial<EditState>,
              `${spec.label} ${fmtDialValue(val, 1, spec.signed)}`,
            );
            syncHeader();
          },
        });
        grid.appendChild(h.el);
        extraDrums.push({ field: spec.key, handle: h });
      }
      body.appendChild(grid);
    } else if (tab === 'curves') {
      curvesHandle = createCurvesPanel(
        cb.getEdits,
        (nextCurves, commitLabel) => {
          cb.onPatch({ curves: nextCurves }, commitLabel);
          syncHeader();
        },
        cb.getLumaHistogram,
      );
      body.appendChild(curvesHandle.el);
      curvesHandle.redraw();
    } else if (tab === 'heal') {
      healHandle = createHealPanel(
        cb.getEdits,
        cb.getHealState(),
        cb.onHealStateChange,
        (spots, commitLabel) => {
          cb.onSpotsChange(spots, commitLabel);
          syncHeader();
        },
      );
      body.appendChild(healHandle.el);
    }
  };

  const renderSpotExpanded = () => {
    const edits = cb.getEdits();
    const st = cb.getState();
    const cur = getSelectedMask();

    const chipsRow = document.createElement('div');
    chipsRow.className = 'oms-spot-chips no-scrollbar oms-fade-on-scrub';

    edits.masks.forEach((m, idx) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = `oms-sub-pill${m.id === cur?.id ? ' is-active' : ''}${m.enabled ? '' : ' is-muted'}`;
      chip.dataset.spotChip = m.id;
      chip.textContent = m.name || `Spot ${idx + 1}`;
      chip.addEventListener('click', () => {
        cb.onStateChange({ selectedMaskId: m.id }, true);
        renderBody();
      });
      chipsRow.appendChild(chip);
    });

    const addTypes: { type: 'radial' | 'linear' | 'brush'; label: string }[] = [
      { type: 'radial', label: '+ Radial' },
      { type: 'linear', label: '+ Linear' },
      { type: 'brush', label: '+ Brush' },
    ];
    for (const at of addTypes) {
      const ab = document.createElement('button');
      ab.type = 'button';
      ab.className = 'oms-preset-chip';
      ab.dataset.addMask = at.type;
      ab.disabled = edits.masks.length >= 8;
      ab.textContent = at.label;
      ab.addEventListener('click', () => {
        cb.onAddMask(at.type);
        renderBody();
      });
      chipsRow.appendChild(ab);
    }
    body.appendChild(chipsRow);

    if (!cur) return;

    const actRow = document.createElement('div');
    actRow.className = 'oms-spot-actions oms-fade-on-scrub';

    const invBtn = document.createElement('button');
    invBtn.type = 'button';
    invBtn.className = `oms-sub-pill${cur.inverted ? ' is-active' : ''}`;
    invBtn.dataset.maskAct = 'invert';
    invBtn.textContent = 'Invert';
    invBtn.addEventListener('click', () => {
      cb.onPatch(
        {
          masks: cb.getEdits().masks.map((m) =>
            m.id === cur.id ? { ...m, inverted: !m.inverted } : m,
          ),
        },
        cur.inverted ? 'Uninvert spot' : 'Invert spot',
      );
      renderBody();
    });

    const ovBtn = document.createElement('button');
    ovBtn.type = 'button';
    ovBtn.className = `oms-sub-pill${st.showMaskOverlay ? ' is-active' : ''}`;
    ovBtn.dataset.maskAct = 'overlay';
    ovBtn.innerHTML = `${st.showMaskOverlay ? ICONS.eye : ICONS.eyeOff}<span>Overlay</span>`;
    ovBtn.addEventListener('click', () => {
      cb.onStateChange({ showMaskOverlay: !cb.getState().showMaskOverlay }, true);
      renderBody();
    });

    const muteBtn = document.createElement('button');
    muteBtn.type = 'button';
    muteBtn.className = `oms-sub-pill${!cur.enabled ? ' is-muted' : ''}`;
    muteBtn.dataset.maskAct = 'enable';
    muteBtn.textContent = cur.enabled ? 'Active' : 'Muted';
    muteBtn.addEventListener('click', () => {
      cb.onPatch(
        {
          masks: cb.getEdits().masks.map((m) =>
            m.id === cur.id ? { ...m, enabled: !m.enabled } : m,
          ),
        },
        cur.enabled ? `Muted ${cur.name}` : `Enabled ${cur.name}`,
      );
      renderBody();
    });

    actRow.append(invBtn, ovBtn, muteBtn);
    body.appendChild(actRow);

    const wheels = document.createElement('div');
    wheels.className = 'oms-hwheel-stack';

    featherWheel = createHorizontalWheel({
      label: 'Feather',
      icon: ICONS.fade,
      dotColor: '#D4D6DC',
      min: 0,
      max: 100,
      step: 5,
      defaultValue: 60,
      value: cur.feather,
      displayScale: 1,
      tickStep: 20,
      minorTicks: 1,
      majorPx: 38,
      signed: false,
      format: (v) => String(Math.round(v)),
      onInput: (val) => {
        cb.onPatch({
          masks: cb.getEdits().masks.map((m) =>
            m.id === cur.id ? { ...m, feather: val } : m,
          ),
        });
      },
      onCommit: (val) => {
        cb.onPatch(
          {
            masks: cb.getEdits().masks.map((m) =>
              m.id === cur.id ? { ...m, feather: val } : m,
            ),
          },
          `Feather ${Math.round(val)}`,
        );
      },
    });
    wheels.appendChild(featherWheel.el);

    if (cur.type === 'brush') {
      brushWheel = createHorizontalWheel({
        label: 'Brush',
        icon: ICONS.heal,
        dotColor: '#D4D6DC',
        min: 5,
        max: 100,
        step: 5,
        defaultValue: 40,
        value: cur.brushSize,
        displayScale: 1,
        tickStep: 20,
        minorTicks: 1,
        majorPx: 38,
        signed: false,
        format: (v) => String(Math.round(v)),
        onInput: (val) => {
          cb.onPatch({
            masks: cb.getEdits().masks.map((m) =>
              m.id === cur.id ? { ...m, brushSize: val } : m,
            ),
          });
        },
        onCommit: (val) => {
          cb.onPatch(
            {
              masks: cb.getEdits().masks.map((m) =>
                m.id === cur.id ? { ...m, brushSize: val } : m,
              ),
            },
            `Brush size ${Math.round(val)}`,
          );
        },
      });
      wheels.appendChild(brushWheel.el);
    }
    body.appendChild(wheels);
  };

  const renderPad = (mountEl: HTMLElement = body) => {
    const st = cb.getState();
    const isSpot = st.mode === 'spot';
    const edits = cb.getEdits();
    const mask = isSpot ? getSelectedMask() : undefined;
    const tempVal = isSpot ? Number(mask?.temperature ?? 0) : edits.temperature;
    const expVal = isSpot ? Number(mask?.exposure ?? 0) : edits.exposure;
    const docked = mountEl !== body;

    const syncLightWarmthDrums = (nextTemp: number, nextExp: number) => {
      for (const d of primaryDrums) {
        if (d.spec.key === 'warmth') d.handle.setValue(nextTemp);
        else if (d.spec.key === 'light') d.handle.setValue(nextExp);
      }
    };

    padHandle = createTactilePad({
      title: docked && isSpot ? (mask?.name || 'Spot') : undefined,
      theme: 'fix',
      getSampleSource: cb.getWorkSource,
      xAxis: {
        min: -100,
        max: 100,
        step: 5,
        defaultValue: 0,
        value: tempVal,
        displayScale: 1,
        negLabel: 'Cooler',
        posLabel: 'Warmer',
      },
      yAxis: {
        min: -2,
        max: 2,
        step: 0.1,
        defaultValue: 0,
        value: expVal,
        displayScale: 0.02,
        negLabel: 'Darker',
        posLabel: 'Brighter',
      },
      onInput: (nextTemp, nextExp, dominant) => {
        const spotNow = cb.getState().mode === 'spot';
        const nextKey: FixDrumKey = dominant === 'x' ? 'warmth' : 'light';
        cb.onStateChange({ activeParamKey: nextKey }, false);
        if (spotNow) {
          const curMask = getSelectedMask();
          if (!curMask) return;
          cb.onPatch({
            masks: cb.getEdits().masks.map((m) =>
              m.id === curMask.id ? { ...m, temperature: nextTemp, exposure: nextExp } : m,
            ),
          });
        } else {
          cb.onPatch({ temperature: nextTemp, exposure: nextExp });
          if (cb.getState().autoAppliedSnapshot) cb.onStateChange({ autoAppliedSnapshot: null }, false);
        }
        syncLightWarmthDrums(nextTemp, nextExp);
        syncHeader();
      },
      onCommit: (nextTemp, nextExp) => {
        const spotNow = cb.getState().mode === 'spot';
        const expDisp = fmtDialValue(nextExp, 0.02, true);
        const tempDisp = fmtDialValue(nextTemp, 1, true);
        if (spotNow) {
          const curMask = getSelectedMask();
          if (!curMask) return;
          cb.onPatch(
            {
              masks: cb.getEdits().masks.map((m) =>
                m.id === curMask.id ? { ...m, temperature: nextTemp, exposure: nextExp } : m,
              ),
            },
            `${curMask.name} Light ${expDisp}`,
          );
        } else {
          cb.onPatch(
            { temperature: nextTemp, exposure: nextExp },
            `Light ${expDisp} / ${tempDisp}`,
          );
        }
        syncLightWarmthDrums(nextTemp, nextExp);
        syncHeader();
      },
    });
    mountEl.appendChild(padHandle.el);
  };

  const renderBody = () => {
    disposeBody();
    syncHeader();
    const st = cb.getState();
    const dockMode = isDockMode();
    if (st.expanded) {
      clearDockedPad();
      if (st.mode === 'whole') renderWholeExpanded();
      else renderSpotExpanded();
    } else if (dockMode) {
      renderSpotSwitcher();
      renderPrimaryDrums();
      if (cb.isDockedPadOpen?.() && cb.dockedPadHost) {
        cb.dockedPadHost.hidden = false;
        renderPad(cb.dockedPadHost);
      } else {
        clearDockedPad();
      }
    } else if (st.padMode) {
      renderSpotSwitcher();
      renderPad(body);
    } else {
      renderSpotSwitcher();
      renderPrimaryDrums();
    }
  };

  wholeBtn.addEventListener('click', () => {
    closeSpotMenu();
    if (cb.getState().mode === 'whole') return;
    cb.onStateChange({ mode: 'whole', showMaskOverlay: false }, true);
    renderBody();
  });

  spotBtn.addEventListener('click', () => {
    closeSpotMenu();
    const edits = cb.getEdits();
    if (edits.masks.length === 0) {
      const dims = cb.getOrientedDims();
      const m = createCircularRadialMask(0.5, 0.5, dims.width, dims.height, 1);
      cb.onStateChange({ mode: 'spot', selectedMaskId: m.id, showMaskOverlay: false }, false);
      cb.onPatch({ masks: [m] }, 'Added spot');
    } else {
      const curId = cb.getState().selectedMaskId;
      const validId = curId && edits.masks.some((m) => m.id === curId) ? curId : edits.masks[0].id;
      cb.onStateChange({ mode: 'spot', selectedMaskId: validId }, true);
    }
    renderBody();
  });

  autoBtn.addEventListener('click', () => {
    const st = cb.getState();
    if (st.autoAppliedSnapshot) {
      cb.onPatch(st.autoAppliedSnapshot, 'Reverted Auto');
      cb.onStateChange({ autoAppliedSnapshot: null }, false);
      syncValues();
      return;
    }
    const src = cb.getWorkSource();
    if (!src) return;
    const px = sampleSourceRgba(src, 128);
    if (!px) return;
    const e = cb.getEdits();
    const snap: Partial<EditState> = {
      exposure: e.exposure,
      contrast: e.contrast,
      highlights: e.highlights,
      shadows: e.shadows,
      whites: e.whites,
      blacks: e.blacks,
      temperature: e.temperature,
      tint: e.tint,
      vibrance: e.vibrance,
    };
    const r = autoEnhanceParams(px);
    const nextPatch: Partial<EditState> = {
      exposure: Math.round(clamp(r.exp / 20, -2, 2) * 100) / 100,
      contrast: clamp(r.con, -100, 100),
      highlights: clamp(r.hi, -100, 100),
      shadows: clamp(r.sh, -100, 100),
      whites: clamp(r.wh, -100, 100),
      blacks: clamp(r.bl, -100, 100),
      temperature: clamp(r.temp, -100, 100),
      tint: clamp(r.tint, -100, 100),
      vibrance: clamp(r.vib, -100, 100),
    };
    cb.onStateChange({ autoAppliedSnapshot: snap }, false);
    cb.onPatch(nextPatch, 'Auto enhance');
    syncValues();
    cb.onNotify('Auto balanced');
  });

  resetBtn.addEventListener('click', () => {
    cb.onStateChange({ autoAppliedSnapshot: null }, false);
    cb.onPatch(
      {
        exposure: 0,
        contrast: 0,
        temperature: 0,
        highlights: 0,
        shadows: 0,
        saturation: 0,
        whites: 0,
        blacks: 0,
        tint: 0,
        vibrance: 0,
        skinTone: 0,
        clarity: 0,
        texture: 0,
        dehaze: 0,
        sharpen: 0,
        denoise: 0,
        curves: createDefaultCurves(),
      },
      'Reset light adjustments',
    );
    syncValues();
  });

  delSpotBtn.addEventListener('click', () => {
    closeSpotMenu();
    cb.onDeleteSelectedMask();
    renderBody();
  });

  addSpotBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    spotMenuOpen = !spotMenuOpen;
    if (spotMenuOpen) {
      buildSpotMenu();
      positionSpotMenu();
      spotMenu.hidden = false;
    } else {
      spotMenu.hidden = true;
    }
    syncHeader();
  });

  padBtn.addEventListener('click', () => {
    closeSpotMenu();
    if (isDockMode()) {
      cb.onToggleDockedPad?.();
      renderBody();
      return;
    }
    const st = cb.getState();
    const nextPad = !(st.padMode && !st.expanded);
    cb.onStateChange({ padMode: nextPad, expanded: false }, true);
    renderBody();
  });

  proBackBtn.addEventListener('click', () => {
    closeSpotMenu();
    cb.onStateChange({ expanded: false }, true);
    renderBody();
  });

  const syncValues = () => {
    const st = cb.getState();
    const edits = cb.getEdits();
    if (computeMaskSig() !== lastMaskSig && !st.expanded) {
      renderSpotSwitcher();
    }
    const mask = st.mode === 'spot' ? getSelectedMask() : undefined;
    for (const d of primaryDrums) {
      const v = st.mode === 'spot'
        ? Number(mask?.[d.spec.editField] ?? 0)
        : Number(edits[d.spec.editField] ?? 0);
      d.handle.setValue(v);
      d.handle.setActive(d.spec.key === st.activeParamKey);
    }
    for (const d of extraDrums) {
      d.handle.setValue(Number(edits[d.field] ?? 0));
    }
    if (padHandle) {
      const tempVal = st.mode === 'spot' ? Number(mask?.temperature ?? 0) : edits.temperature;
      const expVal = st.mode === 'spot' ? Number(mask?.exposure ?? 0) : edits.exposure;
      padHandle.setValues(tempVal, expVal);
    }
    if (featherWheel && mask) featherWheel.setValue(mask.feather);
    if (brushWheel && mask) brushWheel.setValue(mask.brushSize);
    curvesHandle?.redraw();
    healHandle?.refreshCount();
    syncHeader();
  };

  renderBody();
  return {
    el,
    syncValues,
    setHistogram: (hist) => histHandle?.setHistogram(hist),
    refreshHealCount: () => healHandle?.refreshCount(),
    dispose() {
      desktopMq?.removeEventListener('change', onDesktopChange);
      document.removeEventListener('click', onSpotDocClick);
      document.removeEventListener('keydown', onSpotDocKey);
      window.removeEventListener('resize', onSpotWinResize);
      spotMenu.remove();
      disposeBody();
    },
  };
}
