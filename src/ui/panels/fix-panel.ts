import { autoEnhanceParams } from '../../ts/color/auto-enhance.ts';
import {
  clamp,
  createDefaultCurves,
  isAnyCurveModified,
} from '../../engine/edit-math.ts';
import type { EditState, HealSpot, MaskLayer } from '../../engine/types.ts';
import { ICONS } from '../icons.ts';
import { createHorizontalWheel, createVerticalDrum, fmtTenths, type TactileDialHandle } from '../tactile-dial.ts';
import { createTactilePad, type TactilePadHandle } from '../tactile-pad.ts';
import { createCurvesPanel, type CurvesPanelHandle } from './curves-panel.ts';
import { createHealPanel, type HealPanelState } from './heal-panel.ts';

export type FixMode = 'whole' | 'spot';
export type WholeProTab = 'tone' | 'detail' | 'curves' | 'heal';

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

interface DrumSpec {
  key: FixDrumKey;
  label: string;
  icon: string;
  dotColor: string;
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
  { key: 'light', label: 'Light', icon: ICONS.sunSm, dotColor: '#E8E3D8', min: -2, max: 2, step: 0.04, defaultValue: 0, displayScale: 0.2, tickStep: 2, signed: true, minorTicks: 1, editField: 'exposure' },
  { key: 'contrast', label: 'Contrast', icon: ICONS.contrast, dotColor: '#B9BCC4', min: -100, max: 100, step: 2, defaultValue: 0, displayScale: 10, tickStep: 2, signed: true, minorTicks: 1, editField: 'contrast' },
  { key: 'warmth', label: 'Warmth', icon: ICONS.warmth, dotColor: '#E09A58', min: -100, max: 100, step: 2, defaultValue: 0, displayScale: 10, tickStep: 2, signed: true, minorTicks: 1, editField: 'temperature' },
  { key: 'highlights', label: 'Highlights', icon: ICONS.highlights, dotColor: '#EAE6DC', min: -100, max: 100, step: 2, defaultValue: 0, displayScale: 10, tickStep: 2, signed: true, minorTicks: 1, editField: 'highlights' },
  { key: 'shadows', label: 'Shadows', icon: ICONS.shadows, dotColor: '#7F8694', min: -100, max: 100, step: 2, defaultValue: 0, displayScale: 10, tickStep: 2, signed: true, minorTicks: 1, editField: 'shadows' },
  { key: 'colour', label: 'Colour', icon: ICONS.droplet, dotColor: '#D67C6E', min: -100, max: 100, step: 2, defaultValue: 0, displayScale: 10, tickStep: 2, signed: true, minorTicks: 1, editField: 'saturation' },
];

const TONE_EXTRA = [
  { key: 'whites' as const, label: 'Whites', icon: ICONS.highlights, dotColor: '#F2F1EC', min: -100, max: 100, step: 2, defaultValue: 0, displayScale: 10 },
  { key: 'blacks' as const, label: 'Blacks', icon: ICONS.shadows, dotColor: '#6E7480', min: -100, max: 100, step: 2, defaultValue: 0, displayScale: 10 },
  { key: 'tint' as const, label: 'Tint', icon: ICONS.droplet, dotColor: '#C98BB8', min: -100, max: 100, step: 2, defaultValue: 0, displayScale: 10 },
  { key: 'vibrance' as const, label: 'Vibrance', icon: ICONS.sparkle, dotColor: '#6AB8D4', min: -100, max: 100, step: 2, defaultValue: 0, displayScale: 10 },
  { key: 'skinTone' as const, label: 'Skin', icon: ICONS.sunSm, dotColor: '#D9A07E', min: -100, max: 100, step: 2, defaultValue: 0, displayScale: 10 },
];

const DETAIL_EXTRA = [
  { key: 'clarity' as const, label: 'Clarity', icon: ICONS.contrast, dotColor: '#C4C8D0', min: -100, max: 100, step: 2, defaultValue: 0, displayScale: 10, signed: true },
  { key: 'dehaze' as const, label: 'Dehaze', icon: ICONS.fade, dotColor: '#8CA4C2', min: -100, max: 100, step: 2, defaultValue: 0, displayScale: 10, signed: true },
  { key: 'sharpen' as const, label: 'Sharpen', icon: ICONS.highlights, dotColor: '#E4E5EA', min: 0, max: 100, step: 2, defaultValue: 0, displayScale: 10, signed: false },
  { key: 'denoise' as const, label: 'Denoise', icon: ICONS.grain, dotColor: '#989FA8', min: 0, max: 100, step: 2, defaultValue: 0, displayScale: 10, signed: false },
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
  return `${spec.label} ${fmtTenths(val, spec.displayScale, true)}`;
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

  const delSpotBtn = document.createElement('button');
  delSpotBtn.type = 'button';
  delSpotBtn.className = 'oms-circle-icon-btn oms-spot-del-btn';
  delSpotBtn.setAttribute('aria-label', 'Delete active spot');
  delSpotBtn.innerHTML = ICONS.trash;

  const padBtn = document.createElement('button');
  padBtn.type = 'button';
  padBtn.className = 'oms-circle-icon-btn oms-pad-toggle';
  padBtn.setAttribute('data-pad-toggle', 'fix');

  const expandBtn = document.createElement('button');
  expandBtn.type = 'button';
  expandBtn.className = 'oms-circle-icon-btn oms-expand-btn';
  expandBtn.setAttribute('aria-label', 'Toggle more adjustments');
  expandBtn.setAttribute('data-expand', 'fix');
  expandBtn.innerHTML = ICONS.gridExpand;

  headR.append(autoBtn, resetBtn, delSpotBtn, padBtn, expandBtn);
  head.append(seg, headR);

  const body = document.createElement('div');
  body.className = 'oms-fix-body';

  el.append(head, body);

  let primaryDrums: { spec: DrumSpec; handle: TactileDialHandle }[] = [];
  let extraDrums: { field: keyof EditState; handle: TactileDialHandle }[] = [];
  let curvesHandle: CurvesPanelHandle | null = null;
  let healHandle: { el: HTMLElement; refreshCount: () => void } | null = null;
  let featherWheel: TactileDialHandle | null = null;
  let brushWheel: TactileDialHandle | null = null;
  let padHandle: TactilePadHandle | null = null;

  const disposeBody = () => {
    curvesHandle?.dispose();
    curvesHandle = null;
    healHandle = null;
    padHandle?.dispose();
    padHandle = null;
    primaryDrums = [];
    extraDrums = [];
    featherWheel = null;
    brushWheel = null;
    body.innerHTML = '';
  };

  const getSelectedMask = (): MaskLayer | undefined => {
    const st = cb.getState();
    const masks = cb.getEdits().masks;
    return masks.find((m) => m.id === st.selectedMaskId) ?? masks[0];
  };

  const syncHeader = () => {
    const st = cb.getState();
    const edits = cb.getEdits();
    const isSpot = st.mode === 'spot';
    const isPad = st.padMode && !st.expanded;
    wholeBtn.classList.toggle('is-active', !isSpot);
    wholeBtn.setAttribute('aria-selected', String(!isSpot));
    spotBtn.classList.toggle('is-active', isSpot);
    spotBtn.setAttribute('aria-selected', String(isSpot));

    autoBtn.hidden = isSpot;
    autoBtn.classList.toggle('is-on', Boolean(st.autoAppliedSnapshot));
    resetBtn.hidden = isSpot || !isWholeFixModified(edits);
    delSpotBtn.hidden = !isSpot || edits.masks.length === 0;
    padBtn.innerHTML = isPad ? ICONS.drumsToggle : ICONS.padDots;
    padBtn.setAttribute('aria-label', isPad ? 'Switch to Dials mode' : 'Switch to Pad mode');
    padBtn.classList.toggle('is-on', isPad);
    expandBtn.classList.toggle('is-on', st.expanded);
  };

  const renderPrimaryDrums = () => {
    const st = cb.getState();
    const isSpot = st.mode === 'spot';
    const edits = cb.getEdits();
    const mask = isSpot ? getSelectedMask() : undefined;

    const grid = document.createElement('div');
    grid.className = 'oms-vdrum-grid is-cols-6';

    for (const spec of FIX_DRUMS) {
      const currentVal = isSpot
        ? Number(mask?.[spec.editField] ?? 0)
        : Number(edits[spec.editField] ?? 0);
      const handle = createVerticalDrum({
        label: spec.label,
        icon: spec.icon,
        dotColor: spec.dotColor,
        min: spec.min,
        max: spec.max,
        step: spec.step,
        defaultValue: spec.defaultValue,
        value: currentVal,
        displayScale: spec.displayScale,
        tickStep: spec.tickStep,
        signed: spec.signed,
        minorTicks: spec.minorTicks,
        majorPx: 19,
        onFocus: () => {
          cb.onStateChange({ activeParamKey: spec.key }, isSpot);
          primaryDrums.forEach((d) => d.handle.setActive(d.spec.key === spec.key));
        },
        onInput: (val) => {
          cb.onStateChange({ activeParamKey: spec.key }, false);
          if (isSpot) {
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
          syncHeader();
        },
        onCommit: (val) => {
          const disp = fmtTenths(val, spec.displayScale, true);
          if (isSpot) {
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
          syncHeader();
        },
      });
      handle.el.dataset.fixKey = spec.key;
      handle.setActive(spec.key === st.activeParamKey);
      grid.appendChild(handle.el);
      primaryDrums.push({ spec, handle });
    }
    body.appendChild(grid);
  };

  const renderWholeExpanded = () => {
    const st = cb.getState();
    const subNav = document.createElement('div');
    subNav.className = 'oms-sub-nav oms-fade-on-scrub';
    const tabs: { id: WholeProTab; label: string }[] = [
      { id: 'tone', label: 'Tone' },
      { id: 'detail', label: 'Detail' },
      { id: 'curves', label: 'Curves' },
      { id: 'heal', label: 'Heal' },
    ];
    for (const t of tabs) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `oms-sub-pill${st.wholeProTab === t.id ? ' is-active' : ''}`;
      b.dataset.wholePro = t.id;
      b.textContent = t.label;
      b.addEventListener('click', () => {
        cb.onStateChange({ wholeProTab: t.id }, true);
        renderBody();
      });
      subNav.appendChild(b);
    }
    body.appendChild(subNav);

    const edits = cb.getEdits();
    if (st.wholeProTab === 'tone') {
      const grid = document.createElement('div');
      grid.className = 'oms-vdrum-grid is-cols-5';
      for (const spec of TONE_EXTRA) {
        const h = createVerticalDrum({
          label: spec.label,
          icon: spec.icon,
          dotColor: spec.dotColor,
          min: spec.min,
          max: spec.max,
          step: spec.step,
          defaultValue: spec.defaultValue,
          value: Number(edits[spec.key]),
          displayScale: spec.displayScale,
          tickStep: 2,
          signed: true,
          minorTicks: 1,
          majorPx: 17,
          onInput: (val) => {
            cb.onPatch({ [spec.key]: val } as Partial<EditState>);
            syncHeader();
          },
          onCommit: (val) => {
            cb.onPatch(
              { [spec.key]: val } as Partial<EditState>,
              `${spec.label} ${fmtTenths(val, 10, true)}`,
            );
            syncHeader();
          },
        });
        grid.appendChild(h.el);
        extraDrums.push({ field: spec.key, handle: h });
      }
      body.appendChild(grid);
    } else if (st.wholeProTab === 'detail') {
      const grid = document.createElement('div');
      grid.className = 'oms-vdrum-grid is-cols-4';
      for (const spec of DETAIL_EXTRA) {
        const h = createVerticalDrum({
          label: spec.label,
          icon: spec.icon,
          dotColor: spec.dotColor,
          min: spec.min,
          max: spec.max,
          step: spec.step,
          defaultValue: spec.defaultValue,
          value: Number(edits[spec.key]),
          displayScale: spec.displayScale,
          tickStep: 2,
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
              `${spec.label} ${fmtTenths(val, 10, spec.signed)}`,
            );
            syncHeader();
          },
        });
        grid.appendChild(h.el);
        extraDrums.push({ field: spec.key, handle: h });
      }
      body.appendChild(grid);
    } else if (st.wholeProTab === 'curves') {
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
    } else if (st.wholeProTab === 'heal') {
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
      min: 0,
      max: 100,
      step: 1,
      defaultValue: 60,
      value: cur.feather,
      displayScale: 10,
      tickStep: 2,
      minorTicks: 1,
      majorPx: 28,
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
        min: 5,
        max: 100,
        step: 1,
        defaultValue: 40,
        value: cur.brushSize,
        displayScale: 10,
        tickStep: 2,
        minorTicks: 1,
        majorPx: 28,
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

  const renderPad = () => {
    const st = cb.getState();
    const isSpot = st.mode === 'spot';
    const edits = cb.getEdits();
    const mask = isSpot ? getSelectedMask() : undefined;
    const tempVal = isSpot ? Number(mask?.temperature ?? 0) : edits.temperature;
    const expVal = isSpot ? Number(mask?.exposure ?? 0) : edits.exposure;

    padHandle = createTactilePad({
      theme: 'fix',
      getSampleSource: cb.getWorkSource,
      xAxis: {
        min: -100,
        max: 100,
        step: 2,
        defaultValue: 0,
        value: tempVal,
        displayScale: 10,
        negLabel: 'Cooler',
        posLabel: 'Warmer',
      },
      yAxis: {
        min: -2,
        max: 2,
        step: 0.04,
        defaultValue: 0,
        value: expVal,
        displayScale: 0.2,
        negLabel: 'Darker',
        posLabel: 'Brighter',
      },
      onInput: (nextTemp, nextExp, dominant) => {
        const nextKey: FixDrumKey = dominant === 'x' ? 'warmth' : 'light';
        cb.onStateChange({ activeParamKey: nextKey }, false);
        if (isSpot) {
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
        syncHeader();
      },
      onCommit: (nextTemp, nextExp) => {
        const expDisp = fmtTenths(nextExp, 0.2, true);
        const tempDisp = fmtTenths(nextTemp, 10, true);
        if (isSpot) {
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
            `Fix ${expDisp} / ${tempDisp}`,
          );
        }
        syncHeader();
      },
    });
    body.appendChild(padHandle.el);
  };

  const renderBody = () => {
    disposeBody();
    syncHeader();
    const st = cb.getState();
    if (st.expanded) {
      if (st.mode === 'whole') renderWholeExpanded();
      else renderSpotExpanded();
    } else if (st.padMode) {
      renderPad();
    } else {
      renderPrimaryDrums();
    }
  };

  wholeBtn.addEventListener('click', () => {
    if (cb.getState().mode === 'whole') return;
    cb.onStateChange({ mode: 'whole', showMaskOverlay: false }, true);
    renderBody();
  });

  spotBtn.addEventListener('click', () => {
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
      'Reset fix adjustments',
    );
    syncValues();
  });

  delSpotBtn.addEventListener('click', () => {
    cb.onDeleteSelectedMask();
    renderBody();
  });

  padBtn.addEventListener('click', () => {
    const st = cb.getState();
    const nextPad = !(st.padMode && !st.expanded);
    cb.onStateChange({ padMode: nextPad, expanded: false }, true);
    renderBody();
  });

  expandBtn.addEventListener('click', () => {
    const next = !cb.getState().expanded;
    cb.onStateChange({ expanded: next, padMode: false }, true);
    renderBody();
  });

  const syncValues = () => {
    const st = cb.getState();
    const edits = cb.getEdits();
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
    refreshHealCount: () => healHandle?.refreshCount(),
    dispose: disposeBody,
  };
}
