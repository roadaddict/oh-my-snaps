import type { EditState, PrintMediumId } from '../../engine/types.ts';
import { ICONS } from '../icons.ts';
import { createVerticalDrum, fmtTenths, type TactileDialHandle } from '../tactile-dial.ts';
import { createTactilePad, type TactilePadHandle } from '../tactile-pad.ts';

const PRINT_MEDIA: readonly { id: PrintMediumId; label: string; short: string }[] = [
  { id: 'auto', label: 'Auto', short: 'Auto' },
  { id: 'kodak-2383', label: 'Kodak 2383', short: '2383' },
  { id: 'kodak-endura', label: 'Endura', short: 'Endura' },
  { id: 'fuji-3513', label: 'Fuji 3513', short: '3513' },
  { id: 'linear-scan', label: 'Scan', short: 'Scan' },
];

type EffectParamKey =
  | 'halation'
  | 'bloom'
  | 'grain'
  | 'fade'
  | 'vignette'
  | 'pushPull'
  | 'filmDensity'
  | 'filmCompression'
  | 'grainSize'
  | 'lightLeak';

interface EffectSpec {
  key: EffectParamKey;
  label: string;
  icon: string;
  min: number;
  max: number;
  step: number;
  defaultValue: number;
  displayScale: number;
  tickStep: number;
  signed: boolean;
  minorTicks: number;
  format?: (v: number) => string;
  formatTick?: (dv: number) => string;
}

const PRIMARY_EFFECTS: readonly EffectSpec[] = [
  { key: 'halation', label: 'Halation', icon: ICONS.halation, min: 0, max: 100, step: 1, defaultValue: 0, displayScale: 10, tickStep: 1, signed: false, minorTicks: 0 },
  { key: 'bloom', label: 'Bloom', icon: ICONS.bloom, min: 0, max: 100, step: 1, defaultValue: 0, displayScale: 10, tickStep: 1, signed: false, minorTicks: 0 },
  { key: 'grain', label: 'Grain', icon: ICONS.grain, min: 0, max: 100, step: 1, defaultValue: 0, displayScale: 10, tickStep: 1, signed: false, minorTicks: 0 },
  { key: 'fade', label: 'Fade', icon: ICONS.fade, min: 0, max: 100, step: 1, defaultValue: 0, displayScale: 10, tickStep: 1, signed: false, minorTicks: 0 },
  { key: 'vignette', label: 'Vignette', icon: ICONS.vignette, min: -100, max: 100, step: 2, defaultValue: 0, displayScale: 10, tickStep: 2, signed: true, minorTicks: 1 },
];

const LAB_EFFECTS: readonly EffectSpec[] = [
  {
    key: 'pushPull',
    label: 'Push/Pull',
    icon: ICONS.sunSm,
    min: -2,
    max: 2,
    step: 0.1,
    defaultValue: 0,
    displayScale: 1,
    tickStep: 1,
    signed: true,
    minorTicks: 1,
    format: (v) => `${v > 0.04 ? '+' : ''}${Math.abs(v) < 0.05 ? '0.0' : v.toFixed(1)}`,
    formatTick: (dv) => `${dv > 0 ? '+' : ''}${dv}`,
  },
  { key: 'filmDensity', label: 'Density', icon: ICONS.droplet, min: 0, max: 100, step: 1, defaultValue: 0, displayScale: 10, tickStep: 2, signed: false, minorTicks: 1 },
  { key: 'filmCompression', label: 'Compress', icon: ICONS.highlights, min: 0, max: 100, step: 1, defaultValue: 0, displayScale: 10, tickStep: 2, signed: false, minorTicks: 1 },
  {
    key: 'grainSize',
    label: 'Grain Size',
    icon: ICONS.grain,
    min: 1,
    max: 3,
    step: 0.1,
    defaultValue: 1.5,
    displayScale: 1,
    tickStep: 0.5,
    signed: false,
    minorTicks: 1,
    format: (v) => `${v.toFixed(1)}×`,
    formatTick: (dv) => `${dv.toFixed(1)}`,
  },
  { key: 'lightLeak', label: 'Light Leak', icon: ICONS.sparkle, min: 0, max: 100, step: 1, defaultValue: 0, displayScale: 10, tickStep: 2, signed: false, minorTicks: 1 },
];

export function isEffectsModified(e: EditState): boolean {
  return (
    e.printMedium !== 'auto' ||
    Boolean(
      e.pushPull ||
        e.filmDensity ||
        e.filmCompression ||
        e.halation ||
        e.bloom ||
        e.grain ||
        Math.abs(e.grainSize - 1.5) > 0.05 ||
        e.fade ||
        e.vignette ||
        e.lightLeak,
    )
  );
}

export interface EffectsPanelCallbacks {
  getEdits: () => EditState;
  getPadMode: () => boolean;
  onTogglePadMode: () => void;
  onPatch: (patch: Partial<EditState>, commitLabel?: string) => void;
}

export interface EffectsPanelHandle {
  el: HTMLElement;
  syncValues: () => void;
  dispose: () => void;
}

export function createEffectsPanel(cb: EffectsPanelCallbacks): EffectsPanelHandle {
  const el = document.createElement('div');
  el.className = 'oms-tool-panel oms-effects-panel';

  let expanded = false;
  let printPickerOpen = false;
  let activeKey: EffectParamKey = 'halation';

  const head = document.createElement('div');
  head.className = 'oms-panel-head oms-fade-on-scrub';

  const headL = document.createElement('div');
  headL.className = 'oms-panel-head-l';
  const activeLbl = document.createElement('span');
  activeLbl.className = 'oms-effects-active-lbl';
  const activeVal = document.createElement('span');
  activeVal.className = 'oms-effects-active-val tabular-nums';
  const resetBtn = document.createElement('button');
  resetBtn.type = 'button';
  resetBtn.className = 'oms-inline-reset';
  resetBtn.setAttribute('aria-label', 'Reset effects');
  resetBtn.innerHTML = ICONS.resetSmall;
  headL.append(activeLbl, activeVal, resetBtn);

  const headR = document.createElement('div');
  headR.className = 'oms-panel-head-r';
  const printBtn = document.createElement('button');
  printBtn.type = 'button';
  printBtn.className = 'oms-pill-btn oms-print-toggle';
  printBtn.setAttribute('aria-label', 'Select optical print medium');

  const padBtn = document.createElement('button');
  padBtn.type = 'button';
  padBtn.className = 'oms-circle-icon-btn oms-pad-toggle';
  padBtn.setAttribute('data-pad-toggle', 'effects');

  const expandBtn = document.createElement('button');
  expandBtn.type = 'button';
  expandBtn.className = 'oms-circle-icon-btn oms-expand-btn';
  expandBtn.setAttribute('aria-label', 'Toggle film lab controls');
  expandBtn.setAttribute('data-expand', 'effects');
  expandBtn.innerHTML = ICONS.gridExpand;

  headR.append(printBtn, padBtn, expandBtn);
  head.append(headL, headR);

  // Inline 5-pill Print Medium strip (shown when tapping Print pill OR in expanded Lab mode)
  const printRow = document.createElement('div');
  printRow.className = 'oms-print-strip oms-fade-on-scrub';
  const printPills = new Map<PrintMediumId, HTMLButtonElement>();
  for (const pm of PRINT_MEDIA) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'oms-sub-pill';
    b.dataset.print = pm.id;
    b.textContent = pm.short;
    b.addEventListener('click', () => {
      cb.onPatch({ printMedium: pm.id }, `Print: ${pm.label}`);
      printPickerOpen = false;
      syncHeaderAndPrint();
    });
    printRow.appendChild(b);
    printPills.set(pm.id, b);
  }

  const body = document.createElement('div');
  body.className = 'oms-effects-body';
  let mountedDrums: { spec: EffectSpec; handle: TactileDialHandle }[] = [];
  let padHandle: TactilePadHandle | null = null;

  const formatEffectVal = (spec: EffectSpec, v: number) =>
    spec.format ? spec.format(v) : fmtTenths(v, spec.displayScale, spec.signed);

  const syncHeaderAndPrint = () => {
    const edits = cb.getEdits();
    const isPad = cb.getPadMode() && !expanded;
    const spec = [...PRIMARY_EFFECTS, ...LAB_EFFECTS].find((s) => s.key === activeKey) ?? PRIMARY_EFFECTS[0];
    const v = edits[spec.key];
    activeLbl.textContent = isPad ? 'Effects' : spec.label;
    activeVal.textContent = isPad ? '' : formatEffectVal(spec, v);
    resetBtn.hidden = !isEffectsModified(edits);

    const pm = PRINT_MEDIA.find((p) => p.id === edits.printMedium) ?? PRINT_MEDIA[0];
    printBtn.textContent = `Print ${pm.short}`;
    printBtn.classList.toggle('is-on', edits.printMedium !== 'auto' || printPickerOpen);
    padBtn.innerHTML = isPad ? ICONS.dialsToggle : ICONS.padDots;
    padBtn.setAttribute('aria-label', isPad ? 'Switch to Dials mode' : 'Switch to Pad mode');
    padBtn.classList.toggle('is-on', isPad);
    expandBtn.classList.toggle('is-on', expanded);
    printRow.hidden = !(expanded || printPickerOpen);

    for (const [id, b] of printPills) {
      b.classList.toggle('is-active', id === edits.printMedium);
    }
    for (const d of mountedDrums) {
      d.handle.setActive(d.spec.key === activeKey);
    }
  };

  const disposeBody = () => {
    padHandle?.dispose();
    padHandle = null;
    mountedDrums = [];
    body.innerHTML = '';
  };

  const mountBody = () => {
    disposeBody();
    const isPad = cb.getPadMode() && !expanded;
    const edits = cb.getEdits();

    if (isPad) {
      padHandle = createTactilePad({
        theme: 'effects',
        xAxis: {
          min: 0,
          max: 100,
          step: 1,
          defaultValue: 0,
          value: edits.grain,
          displayScale: 10,
          negLabel: 'Clean',
          posLabel: 'Grainy',
        },
        yAxis: {
          min: 0,
          max: 100,
          step: 1,
          defaultValue: 0,
          value: edits.halation,
          displayScale: 10,
          negLabel: 'Crisp',
          posLabel: 'Glow',
        },
        onInput: (grain, glow) => {
          cb.onPatch({ grain: Math.round(grain), halation: Math.round(glow), bloom: Math.round(glow * 0.55) });
          syncHeaderAndPrint();
        },
        onCommit: (grain, glow) => {
          cb.onPatch(
            { grain: Math.round(grain), halation: Math.round(glow), bloom: Math.round(glow * 0.55) },
            `Effects ${fmtTenths(glow, 10, false)} / ${fmtTenths(grain, 10, false)}`,
          );
          syncHeaderAndPrint();
        },
      });
      body.appendChild(padHandle.el);
      syncHeaderAndPrint();
      return;
    }

    const drumsGrid = document.createElement('div');
    drumsGrid.className = 'oms-vdrum-grid is-cols-5';
    const specs = expanded ? LAB_EFFECTS : PRIMARY_EFFECTS;
    if (!specs.some((s) => s.key === activeKey)) {
      activeKey = specs[0].key;
    }
    for (const spec of specs) {
      const handle = createVerticalDrum({
        label: spec.label,
        icon: spec.icon,
        min: spec.min,
        max: spec.max,
        step: spec.step,
        defaultValue: spec.defaultValue,
        value: edits[spec.key],
        displayScale: spec.displayScale,
        tickStep: spec.tickStep,
        signed: spec.signed,
        minorTicks: spec.minorTicks,
        majorPx: spec.tickStep === 1 ? 14 : 18,
        format: spec.format,
        formatTick: spec.formatTick,
        onFocus: () => {
          activeKey = spec.key;
          syncHeaderAndPrint();
        },
        onInput: (val) => {
          activeKey = spec.key;
          cb.onPatch({ [spec.key]: val } as Partial<EditState>);
          syncHeaderAndPrint();
        },
        onCommit: (val) => {
          activeKey = spec.key;
          cb.onPatch(
            { [spec.key]: val } as Partial<EditState>,
            `${spec.label} ${formatEffectVal(spec, val)}`,
          );
          syncHeaderAndPrint();
        },
      });
      handle.el.dataset.effectKey = spec.key;
      drumsGrid.appendChild(handle.el);
      mountedDrums.push({ spec, handle });
    }
    body.appendChild(drumsGrid);
    syncHeaderAndPrint();
  };

  printBtn.addEventListener('click', () => {
    if (expanded) return;
    printPickerOpen = !printPickerOpen;
    syncHeaderAndPrint();
  });

  padBtn.addEventListener('click', () => {
    if (expanded) expanded = false;
    cb.onTogglePadMode();
    mountBody();
  });

  expandBtn.addEventListener('click', () => {
    if (cb.getPadMode()) cb.onTogglePadMode();
    expanded = !expanded;
    printPickerOpen = false;
    mountBody();
  });

  resetBtn.addEventListener('click', () => {
    cb.onPatch(
      {
        printMedium: 'auto',
        pushPull: 0,
        filmDensity: 0,
        filmCompression: 0,
        halation: 0,
        bloom: 0,
        grain: 0,
        grainSize: 1.5,
        fade: 0,
        vignette: 0,
        lightLeak: 0,
      },
      'Reset effects',
    );
    syncValues();
  });

  const syncValues = () => {
    const edits = cb.getEdits();
    for (const d of mountedDrums) {
      d.handle.setValue(edits[d.spec.key]);
    }
    padHandle?.setValues(edits.grain, edits.halation);
    syncHeaderAndPrint();
  };

  el.append(head, printRow, body);
  mountBody();
  return { el, syncValues, dispose: disposeBody };
}
