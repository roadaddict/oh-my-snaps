import type { EditState, FilmFormatId, PrintMediumId } from '../../engine/types.ts';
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

let lastFilmKey: FilmParamKey = 'grain';

export function createFilmLabPanel(
  getEdits: () => EditState,
  onPatch: (patch: Partial<EditState>, commitLabel?: string) => void,
  onReset: () => void,
): HTMLElement {
  const el = document.createElement('div');
  el.className = 'oms-film-panel';

  const topRow = document.createElement('div');
  topRow.className = 'oms-film-top oms-fade-on-scrub';

  const printGroup = document.createElement('div');
  printGroup.className = 'oms-print-tabs no-scrollbar';
  for (const pm of PRINT_MEDIA) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `oms-cat-tab${getEdits().printMedium === pm.id ? ' is-active' : ''}`;
    b.dataset.print = pm.id;
    b.innerHTML = `<span>${pm.label}</span><span class="oms-tab-dot"></span>`;
    b.addEventListener('click', () => {
      onPatch({ printMedium: pm.id }, `Print: ${pm.label}`);
      printGroup.querySelectorAll('.oms-cat-tab').forEach((n) => n.classList.toggle('is-active', n === b));
    });
    printGroup.appendChild(b);
  }

  const fmtSelect = document.createElement('select');
  fmtSelect.className = 'oms-tonal-select';
  fmtSelect.setAttribute('aria-label', 'Film format');
  fmtSelect.innerHTML = `<option value="8mm">8mm</option><option value="16mm">16mm</option><option value="35mm">35mm</option><option value="65mm">65mm</option>`;
  fmtSelect.value = getEdits().filmFormat;
  fmtSelect.addEventListener('change', () => {
    onPatch({ filmFormat: fmtSelect.value as FilmFormatId }, `Format: ${fmtSelect.value}`);
  });

  const resetBtn = document.createElement('button');
  resetBtn.type = 'button';
  resetBtn.className = 'oms-icon-circle-sm';
  resetBtn.setAttribute('aria-label', 'Reset Film Lab');
  resetBtn.innerHTML = ICONS.reset;
  resetBtn.addEventListener('click', () => {
    onReset();
    printGroup.querySelectorAll('.oms-cat-tab').forEach((n, i) => n.classList.toggle('is-active', i === 0));
    fmtSelect.value = getEdits().filmFormat;
    strip.sync(lastFilmKey);
    const spec = PARAMS.find((p) => p.key === lastFilmKey)!;
    dial.setValue(getEdits()[spec.key]);
  });

  topRow.append(printGroup, fmtSelect, resetBtn);

  const curSpec = () => PARAMS.find((p) => p.key === lastFilmKey) ?? PARAMS[0];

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
        min: spec.min,
        max: spec.max,
        step: spec.step,
        defaultValue: spec.def,
        value: getEdits()[spec.key],
        format: spec.fmt,
      });
    },
  );

  const init = curSpec();
  const dial = createVernier({
    min: init.min,
    max: init.max,
    step: init.step,
    defaultValue: init.def,
    value: getEdits()[init.key],
    format: init.fmt,
    compact: true,
    onInput: (val) => {
      onPatch({ [curSpec().key]: val });
      strip.sync(lastFilmKey);
    },
    onCommit: (val) => {
      onPatch({ [curSpec().key]: val }, curSpec().label);
    },
  });

  el.append(topRow, strip.el, dial.el);
  return el;
}
