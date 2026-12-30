import type { EditState, PrintMediumId } from '../../engine/types.ts';
import { ICONS } from '../icons.ts';
import { createDrumRail, createHorizontalWheel, createVerticalDrum, fmtDialValue, type TactileDialHandle } from '../tactile-dial.ts';
import { createTactilePad, type TactilePadHandle } from '../tactile-pad.ts';

const PRINT_MEDIA: readonly { id: PrintMediumId; label: string; short: string; desc: string }[] = [
  { id: 'auto', label: 'Auto', short: 'Auto', desc: 'Stock default paper' },
  { id: 'kodak-2383', label: 'Kodak 2383', short: '2383', desc: 'Cinema print · teal/amber' },
  { id: 'kodak-endura', label: 'Kodak Endura', short: 'Endura', desc: 'Metallic C-41 print' },
  { id: 'fuji-3513', label: 'Fuji 3513', short: '3513', desc: 'Cool cinema print' },
  { id: 'linear-scan', label: 'Linear Scan', short: 'Scan', desc: 'Flat negative scan' },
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
  format?: (v: number) => string;
  formatTick?: (dv: number) => string;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * Math.max(0, Math.min(1, t));
const mixHex = (c1: [number, number, number], c2: [number, number, number], t: number) => {
  const k = Math.max(0, Math.min(1, t));
  return `rgb(${Math.round(lerp(c1[0], c2[0], k))}, ${Math.round(lerp(c1[1], c2[1], k))}, ${Math.round(lerp(c1[2], c2[2], k))})`;
};

const PRIMARY_EFFECTS: readonly EffectSpec[] = [
  {
    key: 'halation',
    label: 'Halation',
    icon: ICONS.halation,
    dotColor: '#D95838',
    dotColorForValue: (dv) => mixHex([115, 72, 64], [230, 86, 52], dv / 100),
    min: 0,
    max: 100,
    step: 5,
    defaultValue: 0,
    displayScale: 1,
    tickStep: 20,
    signed: false,
    minorTicks: 1,
  },
  {
    key: 'bloom',
    label: 'Bloom',
    icon: ICONS.bloom,
    dotColor: '#B8AFA3',
    dotColorForValue: (dv) => mixHex([118, 114, 108], [236, 224, 206], dv / 100),
    min: 0,
    max: 100,
    step: 5,
    defaultValue: 0,
    displayScale: 1,
    tickStep: 20,
    signed: false,
    minorTicks: 1,
  },
  {
    key: 'grain',
    label: 'Grain',
    icon: ICONS.grain,
    dotColor: '#A2A6AE',
    dotColorForValue: (dv) => mixHex([98, 102, 110], [218, 222, 228], dv / 100),
    min: 0,
    max: 100,
    step: 5,
    defaultValue: 0,
    displayScale: 1,
    tickStep: 20,
    signed: false,
    minorTicks: 1,
  },
  {
    key: 'fade',
    label: 'Fade',
    icon: ICONS.fade,
    dotColor: '#858992',
    dotColorForValue: (dv) => mixHex([90, 94, 104], [220, 222, 226], dv / 100),
    min: 0,
    max: 100,
    step: 5,
    defaultValue: 0,
    displayScale: 1,
    tickStep: 20,
    signed: false,
    minorTicks: 1,
  },
  {
    key: 'vignette',
    label: 'Vignette',
    icon: ICONS.vignette,
    dotColor: '#E4E5EA',
    dotColorForValue: (dv) => mixHex([88, 92, 100], [238, 239, 244], (dv + 100) / 200),
    min: -100,
    max: 100,
    step: 5,
    defaultValue: 0,
    displayScale: 1,
    tickStep: 20,
    signed: true,
    minorTicks: 1,
  },
];

const LAB_EFFECTS: readonly EffectSpec[] = [
  {
    key: 'pushPull',
    label: 'Push/Pull',
    icon: ICONS.sunSm,
    dotColor: '#E8A85A',
    dotColorForValue: (dv) =>
      dv < 0
        ? mixHex([200, 204, 212], [108, 158, 226], -dv / 2)
        : mixHex([200, 204, 212], [238, 162, 82], dv / 2),
    min: -2,
    max: 2,
    step: 0.1,
    defaultValue: 0,
    displayScale: 1,
    tickStep: 1,
    signed: true,
    minorTicks: 1,
    format: (v) => (Math.abs(v) < 0.05 ? '0' : `${v > 0 ? '+' : ''}${v.toFixed(1)}`),
    formatTick: (dv) => `${dv > 0 ? '+' : ''}${dv}`,
  },
  {
    key: 'filmDensity',
    label: 'Density',
    icon: ICONS.droplet,
    dotColor: '#C46E4E',
    dotColorForValue: (dv) => mixHex([116, 98, 92], [218, 108, 74], dv / 100),
    min: 0,
    max: 100,
    step: 5,
    defaultValue: 0,
    displayScale: 1,
    tickStep: 20,
    signed: false,
    minorTicks: 1,
  },
  {
    key: 'filmCompression',
    label: 'Compress',
    icon: ICONS.highlights,
    dotColor: '#B8B0A4',
    dotColorForValue: (dv) => mixHex([112, 110, 108], [228, 220, 208], dv / 100),
    min: 0,
    max: 100,
    step: 5,
    defaultValue: 0,
    displayScale: 1,
    tickStep: 20,
    signed: false,
    minorTicks: 1,
  },
  {
    key: 'grainSize',
    label: 'Grain Size',
    icon: ICONS.grain,
    dotColor: '#9AA0AA',
    dotColorForValue: (dv) => mixHex([100, 104, 112], [220, 224, 232], (dv - 1) / 2),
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
  {
    key: 'lightLeak',
    label: 'Light Leak',
    icon: ICONS.sparkle,
    dotColor: '#E07A48',
    dotColorForValue: (dv) => mixHex([122, 82, 62], [242, 126, 62], dv / 100),
    min: 0,
    max: 100,
    step: 5,
    defaultValue: 0,
    displayScale: 1,
    tickStep: 20,
    signed: false,
    minorTicks: 1,
  },
];

const ALL_EFFECTS: readonly EffectSpec[] = [...PRIMARY_EFFECTS, ...LAB_EFFECTS];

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
  dockedPadHost?: HTMLElement | null;
  canDockPad?: () => boolean;
  isDockedPadOpen?: () => boolean;
  onToggleDockedPad?: () => void;
  getWorkSource?: () => HTMLCanvasElement | null;
  getActiveLook?: () => { name: string; isOriginal: boolean };
  onPatch: (patch: Partial<EditState>, commitLabel?: string) => void;
}

export interface EffectsPanelHandle {
  el: HTMLElement;
  syncValues: () => void;
  dispose: () => void;
}

function formatEffectsSummary(e: EditState): string {
  const parts: string[] = [];
  if (e.halation > 0) parts.push(`Halation ${fmtDialValue(e.halation, 1, false)}`);
  if (e.grain > 0) parts.push(`grain ${fmtDialValue(e.grain, 1, false)}`);
  if (parts.length === 0 && e.bloom > 0) parts.push(`Bloom ${fmtDialValue(e.bloom, 1, false)}`);
  if (parts.length === 0 && e.fade > 0) parts.push(`Fade ${fmtDialValue(e.fade, 1, false)}`);
  if (parts.length === 0 && Math.abs(e.vignette) > 0) parts.push(`Vignette ${fmtDialValue(e.vignette, 1, true)}`);
  if (parts.length === 0) return 'Clean';
  const joined = parts.join(', ');
  return joined.charAt(0).toUpperCase() + joined.slice(1);
}

export function createEffectsPanel(cb: EffectsPanelCallbacks): EffectsPanelHandle {
  const el = document.createElement('div');
  el.className = 'oms-tool-panel oms-effects-panel';

  let printMenuOpen = false;
  let activeKey: EffectParamKey = 'halation';

  const head = document.createElement('div');
  head.className = 'oms-panel-head oms-fade-on-scrub';

  const headL = document.createElement('div');
  headL.className = 'oms-panel-head-l';

  const headStack = document.createElement('div');
  headStack.className = 'oms-effects-head-stack';
  const titleRow = document.createElement('div');
  titleRow.className = 'oms-effects-title-row';
  const activeLbl = document.createElement('span');
  activeLbl.className = 'oms-effects-active-lbl';
  const activeVal = document.createElement('span');
  activeVal.className = 'oms-effects-active-val tabular-nums';
  const resetBtn = document.createElement('button');
  resetBtn.type = 'button';
  resetBtn.className = 'oms-inline-reset';
  resetBtn.setAttribute('aria-label', 'Reset film effects');
  resetBtn.innerHTML = ICONS.resetSmall;
  titleRow.append(activeLbl, activeVal, resetBtn);

  const subLbl = document.createElement('span');
  subLbl.className = 'oms-effects-sub tabular-nums';
  subLbl.hidden = true;
  headStack.append(titleRow, subLbl);
  headL.append(headStack);

  const headR = document.createElement('div');
  headR.className = 'oms-panel-head-r';

  const printAnchor = document.createElement('div');
  printAnchor.className = 'oms-popover-anchor';

  const printBtn = document.createElement('button');
  printBtn.type = 'button';
  printBtn.className = 'oms-pill-btn oms-print-toggle';
  printBtn.setAttribute('aria-label', 'Select optical paper type');
  printBtn.setAttribute('aria-haspopup', 'menu');
  printBtn.setAttribute('aria-expanded', 'false');

  const printMenu = document.createElement('div');
  printMenu.className = 'oms-popover-menu';
  printMenu.setAttribute('role', 'menu');
  printMenu.hidden = true;

  const printItems = new Map<PrintMediumId, HTMLButtonElement>();
  for (const pm of PRINT_MEDIA) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'oms-popover-item';
    b.setAttribute('role', 'menuitemradio');
    b.dataset.print = pm.id;
    b.innerHTML = `<span class="oms-popover-item-txt"><strong>${pm.label}</strong><small>${pm.desc}</small></span><span class="oms-popover-check">${ICONS.check}</span>`;
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      cb.onPatch({ printMedium: pm.id }, `Print: ${pm.label}`);
      closePrintMenu();
      syncHeaderAndPrint();
    });
    printMenu.appendChild(b);
    printItems.set(pm.id, b);
  }
  printAnchor.append(printBtn);
  document.body.appendChild(printMenu);

  const padBtn = document.createElement('button');
  padBtn.type = 'button';
  padBtn.className = 'oms-circle-icon-btn oms-pad-toggle';
  padBtn.setAttribute('data-pad-toggle', 'effects');

  headR.append(printAnchor, padBtn);
  head.append(headL, headR);

  const positionPrintMenu = () => {
    const r = printBtn.getBoundingClientRect();
    printMenu.style.right = `${Math.max(12, window.innerWidth - r.right)}px`;
    printMenu.style.bottom = `${Math.max(12, window.innerHeight - r.top + 8)}px`;
    printMenu.style.top = 'auto';
    printMenu.style.left = 'auto';
  };

  const closePrintMenu = () => {
    if (!printMenuOpen) return;
    printMenuOpen = false;
    printMenu.hidden = true;
    printBtn.setAttribute('aria-expanded', 'false');
    printBtn.classList.toggle('is-on', cb.getEdits().printMedium !== 'auto');
  };

  const onDocClick = (e: MouseEvent) => {
    const t = e.target as Node;
    if (printMenuOpen && !printBtn.contains(t) && !printMenu.contains(t)) closePrintMenu();
  };
  const onDocKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && printMenuOpen) closePrintMenu();
  };
  const onWinResize = () => {
    if (printMenuOpen) closePrintMenu();
  };
  document.addEventListener('click', onDocClick);
  document.addEventListener('keydown', onDocKey);
  window.addEventListener('resize', onWinResize);

  const body = document.createElement('div');
  body.className = 'oms-effects-body';
  let mountedDrums: { spec: EffectSpec; handle: TactileDialHandle }[] = [];
  let drumRailHandle: { wrap: HTMLElement; rail: HTMLElement; dispose: () => void } | null = null;
  let padHandle: TactilePadHandle | null = null;

  const formatEffectVal = (spec: EffectSpec, v: number) =>
    spec.format ? spec.format(v) : fmtDialValue(v, spec.displayScale, spec.signed);

  const isDockMode = () => Boolean(cb.canDockPad?.() && cb.dockedPadHost);
  const clearDockedPad = () => {
    if (cb.dockedPadHost) {
      cb.dockedPadHost.innerHTML = '';
      cb.dockedPadHost.hidden = true;
    }
  };

  const syncHeaderAndPrint = () => {
    const edits = cb.getEdits();
    const dockMode = isDockMode();
    const isPad = dockMode ? Boolean(cb.isDockedPadOpen?.()) : cb.getPadMode();
    const spec = ALL_EFFECTS.find((s) => s.key === activeKey) ?? ALL_EFFECTS[0];
    const v = edits[spec.key];

    padBtn.hidden = false;

    if (!dockMode && isPad) {
      activeLbl.textContent = 'Film';
      activeVal.textContent = '';
      subLbl.textContent = formatEffectsSummary(edits);
      subLbl.hidden = false;
    } else {
      activeLbl.textContent = spec.label;
      activeVal.textContent = formatEffectVal(spec, v);
      subLbl.hidden = true;
    }
    resetBtn.hidden = !isEffectsModified(edits);

    const pm = PRINT_MEDIA.find((p) => p.id === edits.printMedium) ?? PRINT_MEDIA[0];
    printBtn.innerHTML = `<span>Print ${pm.short}</span><span class="oms-pill-chev">${ICONS.chevronDown}</span>`;
    printBtn.classList.toggle('is-on', edits.printMedium !== 'auto' || printMenuOpen);
    printBtn.setAttribute('aria-expanded', String(printMenuOpen));
    if (printMenuOpen) positionPrintMenu();
    printMenu.hidden = !printMenuOpen;

    padBtn.innerHTML = dockMode ? ICONS.padDots : (isPad ? ICONS.drumsToggle : ICONS.padDots);
    padBtn.setAttribute(
      'aria-label',
      dockMode
        ? (isPad ? 'Hide Magic Pad' : 'Show Magic Pad')
        : (isPad ? 'Switch to Dials mode' : 'Switch to Pad mode'),
    );
    padBtn.classList.toggle('is-on', isPad);

    for (const [id, b] of printItems) {
      const on = id === edits.printMedium;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-checked', String(on));
    }
    for (const d of mountedDrums) {
      d.handle.setActive(d.spec.key === activeKey);
    }
  };

  const disposeBody = () => {
    padHandle?.dispose();
    padHandle = null;
    clearDockedPad();
    drumRailHandle?.dispose();
    drumRailHandle = null;
    mountedDrums = [];
    body.innerHTML = '';
  };

  const desktopMq = typeof window !== 'undefined' ? window.matchMedia('(min-width: 1024px)') : null;
  let isDesktop = desktopMq?.matches ?? false;
  const onDesktopChange = () => {
    const next = desktopMq?.matches ?? false;
    if (next !== isDesktop) {
      isDesktop = next;
      if (isDockMode() || !cb.getPadMode()) mountBody();
    }
  };
  desktopMq?.addEventListener('change', onDesktopChange);

  const syncDrumsFromEdits = () => {
    const latest = cb.getEdits();
    for (const d of mountedDrums) d.handle.setValue(latest[d.spec.key]);
  };

  const mountPad = (target: HTMLElement) => {
    const edits = cb.getEdits();
    padHandle = createTactilePad({
      theme: 'effects',
      getSampleSource: cb.getWorkSource,
      xAxis: {
        min: 0,
        max: 100,
        step: 5,
        defaultValue: 0,
        value: edits.grain,
        displayScale: 1,
        negLabel: 'Clean',
        posLabel: 'Grainy',
      },
      yAxis: {
        min: 0,
        max: 100,
        step: 5,
        defaultValue: 0,
        value: edits.halation,
        displayScale: 1,
        negLabel: 'Clean',
        posLabel: 'Dreamy',
      },
      onInput: (xVal, yVal) => {
        cb.onPatch({
          grain: Math.round(xVal),
          halation: Math.round(yVal),
          bloom: Math.round(yVal * 0.65),
        });
        syncDrumsFromEdits();
        syncHeaderAndPrint();
      },
      onCommit: (xVal, yVal) => {
        cb.onPatch(
          {
            grain: Math.round(xVal),
            halation: Math.round(yVal),
            bloom: Math.round(yVal * 0.65),
          },
          `Film ${fmtDialValue(yVal, 1, false)} / ${fmtDialValue(xVal, 1, false)}`,
        );
        syncDrumsFromEdits();
        syncHeaderAndPrint();
      },
    });
    target.appendChild(padHandle.el);
  };

  const mountBody = () => {
    disposeBody();
    const dockMode = isDockMode();
    const isPad = cb.getPadMode();
    const edits = cb.getEdits();

    if (!dockMode && isPad) {
      mountPad(body);
      syncHeaderAndPrint();
      return;
    }

    const useHorizontal = isDesktop && ALL_EFFECTS.length > 5;
    const makeControl = (spec: EffectSpec) => {
      const cfg = {
        label: spec.label,
        icon: spec.icon,
        dotColor: spec.dotColor,
        dotColorForValue: spec.dotColorForValue,
        min: spec.min,
        max: spec.max,
        step: spec.step,
        defaultValue: spec.defaultValue,
        value: edits[spec.key],
        displayScale: spec.displayScale,
        tickStep: spec.tickStep,
        signed: spec.signed,
        minorTicks: spec.minorTicks,
        majorPx: useHorizontal ? 36 : 18,
        allowHorizontalScroll: !useHorizontal,
        format: spec.format,
        formatTick: spec.formatTick,
        onFocus: () => {
          activeKey = spec.key;
          syncHeaderAndPrint();
        },
        onInput: (val: number) => {
          activeKey = spec.key;
          cb.onPatch({ [spec.key]: val } as Partial<EditState>);
          if (padHandle) {
            const e = cb.getEdits();
            padHandle.setValues(e.grain, e.halation);
          }
          syncHeaderAndPrint();
        },
        onCommit: (val: number) => {
          activeKey = spec.key;
          cb.onPatch(
            { [spec.key]: val } as Partial<EditState>,
            `${spec.label} ${formatEffectVal(spec, val)}`,
          );
          if (padHandle) {
            const e = cb.getEdits();
            padHandle.setValues(e.grain, e.halation);
          }
          syncHeaderAndPrint();
        },
      };
      const handle = useHorizontal ? createHorizontalWheel(cfg) : createVerticalDrum(cfg);
      handle.el.dataset.effectKey = spec.key;
      mountedDrums.push({ spec, handle });
      return handle.el;
    };

    if (useHorizontal) {
      const stack = document.createElement('div');
      stack.className = 'oms-hwheel-stack is-dense';
      for (const spec of PRIMARY_EFFECTS) stack.appendChild(makeControl(spec));
      const grp = document.createElement('div');
      grp.className = 'oms-hwheel-group-lbl oms-fade-on-scrub';
      grp.textContent = 'Chemistry';
      stack.appendChild(grp);
      for (const spec of LAB_EFFECTS) stack.appendChild(makeControl(spec));
      body.appendChild(stack);
    } else {
      const items = ALL_EFFECTS.map(makeControl);
      drumRailHandle = createDrumRail(items);
      body.appendChild(drumRailHandle.wrap);
    }

    if (dockMode && cb.isDockedPadOpen?.() && cb.dockedPadHost) {
      cb.dockedPadHost.hidden = false;
      mountPad(cb.dockedPadHost);
    } else {
      clearDockedPad();
    }
    syncHeaderAndPrint();
  };

  printBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    printMenuOpen = !printMenuOpen;
    if (printMenuOpen) positionPrintMenu();
    syncHeaderAndPrint();
  });

  padBtn.addEventListener('click', () => {
    closePrintMenu();
    if (isDockMode()) cb.onToggleDockedPad?.();
    else cb.onTogglePadMode();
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
      'Reset film effects',
    );
    syncValues();
  });

  const syncValues = () => {
    const edits = cb.getEdits();
    padHandle?.setValues(edits.grain, edits.halation);
    for (const d of mountedDrums) {
      d.handle.setValue(edits[d.spec.key]);
    }
    syncHeaderAndPrint();
  };

  el.append(head, body);
  mountBody();
  return {
    el,
    syncValues,
    dispose() {
      desktopMq?.removeEventListener('change', onDesktopChange);
      document.removeEventListener('click', onDocClick);
      document.removeEventListener('keydown', onDocKey);
      window.removeEventListener('resize', onWinResize);
      printMenu.remove();
      disposeBody();
    },
  };
}
