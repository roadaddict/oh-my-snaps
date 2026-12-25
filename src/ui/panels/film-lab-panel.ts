import type { EditState, PrintMediumId } from '../../engine/types.ts';
import { ICONS } from '../icons.ts';
import { createParamStrip } from '../param-strip.ts';
import { createVernier, formatSigned } from '../vernier.ts';

const PRINT_MEDIA: readonly { id: PrintMediumId; label: string }[] = [
  { id: 'auto', label: 'Auto' },
  { id: 'kodak-2383', label: '2383' },
  { id: 'kodak-endura', label: 'Endura' },
  { id: 'fuji-3513', label: '3513' },
  { id: 'linear-scan', label: 'Scan' },
];

type FilmParamKey =
  | 'pushPull'
  | 'filmDensity'
  | 'filmCompression'
  | 'halation'
  | 'bloom'
  | 'grain'
  | 'grainSize'
  | 'fade'
  | 'vignette'
  | 'lightLeak';

const PARAMS: readonly {
  key: FilmParamKey;
  label: string;
  min: number;
  max: number;
  step: number;
  def: number;
  fmt: (v: number) => string;
}[] = [
  { key: 'pushPull', label: 'Push/Pull', min: -2, max: 2, step: 0.1, def: 0, fmt: (v) => `${formatSigned(v, 1)} EV` },
  { key: 'filmDensity', label: 'Density', min: 0, max: 100, step: 1, def: 0, fmt: (v) => String(Math.round(v)) },
  { key: 'filmCompression', label: 'Compress', min: 0, max: 100, step: 1, def: 0, fmt: (v) => String(Math.round(v)) },
  { key: 'halation', label: 'Halation', min: 0, max: 100, step: 1, def: 0, fmt: (v) => String(Math.round(v)) },
  { key: 'bloom', label: 'Bloom', min: 0, max: 100, step: 1, def: 0, fmt: (v) => String(Math.round(v)) },
  { key: 'grain', label: 'Grain', min: 0, max: 100, step: 1, def: 0, fmt: (v) => String(Math.round(v)) },
  { key: 'grainSize', label: 'Grain Size', min: 1, max: 3, step: 0.1, def: 1.5, fmt: (v) => `${v.toFixed(1)}×` },
  { key: 'fade', label: 'Fade', min: 0, max: 100, step: 1, def: 0, fmt: (v) => String(Math.round(v)) },
  { key: 'vignette', label: 'Vignette', min: -100, max: 100, step: 1, def: 0, fmt: (v) => formatSigned(v) },
  { key: 'lightLeak', label: 'Light Leak', min: 0, max: 100, step: 1, def: 0, fmt: (v) => String(Math.round(v)) },
];

let lastFilmKey: FilmParamKey = 'pushPull';

export function createFilmLabPanel(
  getEdits: () => EditState,
  onPatch: (patch: Partial<EditState>, commitLabel?: string) => void,
  onReset: () => void,
): HTMLElement {
  const el = document.createElement('div');
  el.className = 'oms-film-panel';

  const isModified = () => {
    const e = getEdits();
    return e.printMedium !== 'auto' || PARAMS.some((p) => Math.abs(e[p.key] - p.def) > p.step * 0.4);
  };

  // Match FilmLabPanel.tsx: left mono PRINT label + 5 borderless pills (no 35mm select!)
  const topRow = document.createElement('div');
  topRow.className = 'oms-film-top oms-fade-on-scrub';

  const printLbl = document.createElement('span');
  printLbl.className = 'oms-print-lbl';
  printLbl.textContent = 'PRINT';

  const printGroup = document.createElement('div');
  printGroup.className = 'oms-print-pills no-scrollbar';
  printGroup.setAttribute('role', 'group');
  printGroup.setAttribute('aria-label', 'Optical print medium');

  const syncPrintPills = () => {
    const cur = getEdits().printMedium;
    printGroup.querySelectorAll<HTMLButtonElement>('[data-print]').forEach((n) => {
      const on = n.dataset.print === cur;
      n.classList.toggle('is-active', on);
      n.setAttribute('aria-pressed', String(on));
    });
  };

  for (const pm of PRINT_MEDIA) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'oms-print-pill';
    b.dataset.print = pm.id;
    b.textContent = pm.label;
    b.addEventListener('click', () => {
      onPatch({ printMedium: pm.id }, `Print: ${pm.label}`);
      syncPrintPills();
      syncReset();
    });
    printGroup.appendChild(b);
  }
  syncPrintPills();
  topRow.append(printLbl, printGroup);

  const curSpec = () => PARAMS.find((p) => p.key === lastFilmKey) ?? PARAMS[0];

  const resetBtn = document.createElement('button');
  resetBtn.type = 'button';
  resetBtn.className = 'oms-param-reset oms-fade-on-scrub';
  resetBtn.setAttribute('aria-label', 'Reset Film Lab');
  resetBtn.title = 'Reset Film Lab';
  resetBtn.innerHTML = ICONS.reset;
  resetBtn.hidden = true;
  const syncReset = () => {
    resetBtn.hidden = !isModified();
  };

  const stripRow = document.createElement('div');
  stripRow.className = 'oms-strip-with-reset';

  const strip = createParamStrip(
    PARAMS.map((p) => ({
      key: p.key,
      label: p.label,
      isModified: () => Math.abs(getEdits()[p.key] - p.def) > p.step * 0.4,
      displayValue: () => p.fmt(getEdits()[p.key]),
    })),
    lastFilmKey,
    (nextKey) => {
      lastFilmKey = nextKey as FilmParamKey;
      const spec = curSpec();
      dial.updateConfig({
        label: spec.label,
        min: spec.min,
        max: spec.max,
        step: spec.step,
        defaultValue: spec.def,
        value: getEdits()[spec.key],
        format: spec.fmt,
      });
    },
  );
  stripRow.append(strip.el, resetBtn);

  const init = curSpec();
  const dial = createVernier({
    label: init.label,
    min: init.min,
    max: init.max,
    step: init.step,
    defaultValue: init.def,
    value: getEdits()[init.key],
    format: init.fmt,
    onInput: (val) => {
      onPatch({ [curSpec().key]: val });
      strip.sync(lastFilmKey);
      syncReset();
    },
    onCommit: (val) => {
      onPatch({ [curSpec().key]: val }, curSpec().label);
      syncReset();
    },
  });

  resetBtn.addEventListener('click', () => {
    onReset();
    syncPrintPills();
    strip.sync(lastFilmKey);
    dial.setValue(getEdits()[curSpec().key]);
    syncReset();
  });

  syncReset();
  el.append(topRow, stripRow, dial.el);
  return el;
}
