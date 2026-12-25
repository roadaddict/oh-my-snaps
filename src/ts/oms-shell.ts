/**
 * Oh My Snaps unified 4-tab mobile shell, context-aware top bar, Film Lab,
 * unified HSL + Point Color bar, clean Crop sheet, and Look Strength sheet.
 *
 * Strictly zero-stack-change and zero-perf-regression: every control drives
 * the existing WebGL2 shader pipeline (`FXR`) and DOM controls directly.
 */

import { getDehancerLook } from './dehancer/dehancer-looks.ts';
import { OMS_ICONS, openOmsThemeModal } from './oms-theme.ts';
import {
  createParamStrip,
  createVernierDial,
  installGlobalScrubFade,
  type OmsParamSpec,
  type OmsParamStripController,
  type OmsVernierController,
} from './oms-vernier.ts';

type OmsRootTab = 'looks' | 'adjust' | 'film' | 'crop';
type OmsSubMode = null | 'light' | 'color' | 'detail' | 'look-strength' | 'crop' | 'external';

interface OmsLegacyWindow extends Window {
  fxSection?: (name: string, noSheet?: boolean) => void;
  fxSheetClose?: () => void;
  fxToolsClose?: () => void;
  fxUndo?: () => void;
  fxRedo?: () => void;
  fxUpdate?: () => void;
  fxMobileExportSheet?: () => void;
  fxHistoryPush?: () => void;
  autoEnhance?: () => void;
  wbEyedropper?: () => void;
  pcEyedropper?: () => void;
  pcSlider?: (key: string, v: number) => void;
  pcDelete?: () => void;
  hslSlider?: (key: string, v: number) => void;
  hslResetBand?: () => void;
  selectPrint?: (v: string) => void;
  geomRotate?: (deg: number) => void;
  geomFlip?: (axis: 'h' | 'v') => void;
  geomReset?: () => void;
  cropSetAspect?: (v: string) => void;
  cropSetOrientation?: (horiz: boolean) => void;
  cropSetGrid?: (v: string) => void;
  cropApply?: () => void;
  cropCancel?: () => void;
  cropEnter?: () => void;
  cropMode?: boolean;
  fxCompare?: boolean;
  renderPreview?: () => void;
  hslBand?: string;
  hslState?: unknown;
  pcSel?: number;
  fxState?: {
    hsl?: Record<string, Record<string, number>>;
    pointColors?: Array<{ hue: number; sat: number; lum: number; range: number; rgb?: number[] }>;
  };
  csIsFav?: (val: string) => boolean;
  csToggleFav?: (cell: HTMLElement | null, val: string) => void;
  omsOpenLookStrength?: (val: string, label: string) => void;
  omsShell?: {
    setTab: (tab: OmsRootTab) => void;
    openAdjustGroup: (group: string) => void;
    closeSubSheet: () => void;
    getState: () => { tab: OmsRootTab; subMode: OmsSubMode };
  };
}

const W = () => window as unknown as OmsLegacyWindow;

const LIGHT_PARAMS: readonly OmsParamSpec[] = [
  { key: 'exp', label: 'Exposure', sliderId: 'sl-adj-exp', toggleId: 'tg-adjust', fieldsId: 'ff-adjust', defaultValue: 0 },
  { key: 'con', label: 'Contrast', sliderId: 'sl-adj-con', toggleId: 'tg-adjust', fieldsId: 'ff-adjust', defaultValue: 0 },
  { key: 'hi', label: 'Highlights', sliderId: 'sl-adj-hi', toggleId: 'tg-adjust', fieldsId: 'ff-adjust', defaultValue: 0 },
  { key: 'sh', label: 'Shadows', sliderId: 'sl-adj-sh', toggleId: 'tg-adjust', fieldsId: 'ff-adjust', defaultValue: 0 },
  { key: 'wh', label: 'Whites', sliderId: 'sl-adj-wh', toggleId: 'tg-adjust', fieldsId: 'ff-adjust', defaultValue: 0 },
  { key: 'bl', label: 'Blacks', sliderId: 'sl-adj-bl', toggleId: 'tg-adjust', fieldsId: 'ff-adjust', defaultValue: 0 },
];

const COLOR_PARAMS: readonly OmsParamSpec[] = [
  {
    key: 'temp',
    label: 'Temp',
    sliderId: 'sl-adj-temp',
    toggleId: 'tg-adjust',
    fieldsId: 'ff-adjust',
    defaultValue: 0,
    spectrum: 'linear-gradient(to right, #4d8bff, #f5f5f0, #ff9f43)',
  },
  {
    key: 'tint',
    label: 'Tint',
    sliderId: 'sl-adj-tint',
    toggleId: 'tg-adjust',
    fieldsId: 'ff-adjust',
    defaultValue: 0,
    spectrum: 'linear-gradient(to right, #51cf66, #f5f5f0, #c065f5)',
  },
  { key: 'vib', label: 'Vibrance', sliderId: 'sl-adj-vib', toggleId: 'tg-adjust', fieldsId: 'ff-adjust', defaultValue: 0 },
  { key: 'sat', label: 'Saturation', sliderId: 'sl-adj-sat', toggleId: 'tg-adjust', fieldsId: 'ff-adjust', defaultValue: 0 },
  { key: 'skin', label: 'Skin', sliderId: 'sl-adj-skin', toggleId: 'tg-adjust', fieldsId: 'ff-adjust', defaultValue: 0 },
];

const DETAIL_PARAMS: readonly OmsParamSpec[] = [
  { key: 'fine', label: 'Fine', sliderId: 'sl-adj-wavelet-1', toggleId: 'tg-adjust', fieldsId: 'ff-adjust', defaultValue: 0 },
  { key: 'small', label: 'Small', sliderId: 'sl-adj-wavelet-2', toggleId: 'tg-adjust', fieldsId: 'ff-adjust', defaultValue: 0 },
  { key: 'med', label: 'Medium', sliderId: 'sl-adj-wavelet-3', toggleId: 'tg-adjust', fieldsId: 'ff-adjust', defaultValue: 0 },
  { key: 'sharp', label: 'Sharpen', sliderId: 'sl-adj-sharp', toggleId: 'tg-nr', fieldsId: 'ff-nr', defaultValue: 0 },
  { key: 'nrl', label: 'Denoise L', sliderId: 'sl-nr-lum', toggleId: 'tg-nr', fieldsId: 'ff-nr', defaultValue: 0 },
  { key: 'nrc', label: 'Denoise C', sliderId: 'sl-nr-col', toggleId: 'tg-nr', fieldsId: 'ff-nr', defaultValue: 0 },
];

const ART_SLIDERS = ['sl-art-du', 'sl-art-sc', 'sl-art-lk'] as const;

const FILM_PARAMS: readonly OmsParamSpec[] = [
  { key: 'grain', label: 'Grain', sliderId: 'sl-grain-a', toggleId: 'tg-grain', fieldsId: 'ff-grain', toggleDriven: true, defaultValue: 0 },
  { key: 'gsz', label: 'Size', sliderId: 'sl-grain-sz', toggleId: 'tg-grain', fieldsId: 'ff-grain', defaultValue: 3 },
  { key: 'hal', label: 'Halation', sliderId: 'sl-hal-a', toggleId: 'tg-hal', fieldsId: 'ff-hal', toggleDriven: true, defaultValue: 0 },
  { key: 'halr', label: 'Radius', sliderId: 'sl-hal-r', toggleId: 'tg-hal', fieldsId: 'ff-hal', defaultValue: 6 },
  { key: 'bloom', label: 'Bloom', sliderId: 'sl-bloom-a', toggleId: 'tg-bloom', fieldsId: 'ff-bloom', toggleDriven: true, defaultValue: 0 },
  { key: 'dust', label: 'Dust', sliderId: 'sl-art-du', toggleId: 'tg-art', fieldsId: 'ff-art', toggleDriven: true, siblingSliderIds: ART_SLIDERS, defaultValue: 0 },
  { key: 'scratch', label: 'Scratches', sliderId: 'sl-art-sc', toggleId: 'tg-art', fieldsId: 'ff-art', toggleDriven: true, siblingSliderIds: ART_SLIDERS, defaultValue: 0 },
  { key: 'leak', label: 'Light Leak', sliderId: 'sl-art-lk', toggleId: 'tg-art', fieldsId: 'ff-art', toggleDriven: true, siblingSliderIds: ART_SLIDERS, defaultValue: 0 },
  { key: 'vig', label: 'Vignette', sliderId: 'sl-vig', toggleId: 'tg-vig', fieldsId: 'ff-vig', toggleDriven: true, defaultValue: 0 },
];

const ADJUST_GROUPS: readonly { key: string; label: string; icon: string }[] = [
  { key: 'light', label: 'Light', icon: OMS_ICONS.sun },
  { key: 'curves', label: 'Curves', icon: OMS_ICONS.curve },
  { key: 'color', label: 'Color', icon: OMS_ICONS.droplet },
  { key: 'hsl', label: 'HSL', icon: OMS_ICONS.hsl },
  { key: 'wheels', label: 'Wheels', icon: OMS_ICONS.wheels },
  { key: 'detail', label: 'Detail', icon: OMS_ICONS.detail },
  { key: 'local', label: 'Masks', icon: OMS_ICONS.mask },
  { key: 'retouch', label: 'Heal', icon: OMS_ICONS.heal },
];

let activeTab: OmsRootTab = 'looks';
let subMode: OmsSubMode = null;
let dockEl: HTMLElement | null = null;
let floatWrapEl: HTMLElement | null = null;
let activeParamKey: Record<string, string> = {
  light: 'exp',
  color: 'temp',
  detail: 'sharp',
  film: 'grain',
};

let activeStrip: OmsParamStripController | null = null;
let activeDial: OmsVernierController | null = null;

function isMobile(): boolean {
  return document.body.classList.contains('mobile-fx');
}

function setSubsheetOpen(open: boolean): void {
  document.body.classList.toggle('oms-subsheet-open', open && isMobile());
  if (floatWrapEl) {
    floatWrapEl.hidden = !(open && isMobile());
  }
}

function syncNavActive(): void {
  const nav = document.getElementById('fx-mobile-nav');
  if (!nav) return;
  nav.querySelectorAll<HTMLButtonElement>('[data-oms-tab]').forEach((btn) => {
    const tab = btn.dataset.omsTab as OmsRootTab;
    const on = tab === activeTab;
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-selected', String(on));
  });
}

function rebuildFloatingCornerPills(): void {
  const canvasWrap = document.querySelector('.fx-canvas-wrap') as HTMLElement | null;
  if (!canvasWrap || document.getElementById('oms-float-controls')) return;

  const wrap = document.createElement('div');
  wrap.id = 'oms-float-controls';
  wrap.hidden = true;
  wrap.innerHTML = `
    <div class="oms-float-tl oms-fade-on-scrub">
      <button type="button" class="oms-float-pill" data-oms-act="undo" aria-label="Undo">${OMS_ICONS.undo}</button>
      <button type="button" class="oms-float-pill" data-oms-act="redo" aria-label="Redo">${OMS_ICONS.redo}</button>
    </div>
    <div class="oms-float-tr oms-fade-on-scrub">
      <button type="button" class="oms-float-pill" data-oms-act="compare" aria-label="Compare original">${OMS_ICONS.compare}</button>
      <button type="button" class="oms-float-pill oms-float-done" data-oms-act="done" aria-label="Done">${OMS_ICONS.check}</button>
    </div>`;

  wrap.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-oms-act]');
    if (!btn) return;
    const act = btn.dataset.omsAct;
    const w = W();
    if (act === 'undo') w.fxUndo?.();
    else if (act === 'redo') w.fxRedo?.();
    else if (act === 'compare') {
      w.fxCompare = !w.fxCompare;
      w.renderPreview?.();
      btn.classList.toggle('is-active', Boolean(w.fxCompare));
    } else if (act === 'done') {
      closeSubSheet();
    }
  });

  canvasWrap.appendChild(wrap);
  floatWrapEl = wrap;
}

function ensureDock(): HTMLElement {
  if (dockEl) return dockEl;
  const nav = document.getElementById('fx-mobile-nav');
  const el = document.createElement('div');
  el.id = 'oms-dock';
  el.className = 'oms-dock oms-dock-scrub-clear';
  el.hidden = true;
  if (nav?.parentElement) {
    nav.parentElement.insertBefore(el, nav);
  } else {
    document.body.appendChild(el);
  }
  dockEl = el;
  return el;
}

function renderParamSubSheet(
  title: string,
  groupKey: 'light' | 'color' | 'detail',
  params: readonly OmsParamSpec[],
  extraAction?: { label: string; onClick: () => void },
): void {
  const dock = ensureDock();
  dock.innerHTML = '';
  dock.hidden = false;

  let curKey = activeParamKey[groupKey] || params[0].key;
  let curSpec = params.find((p) => p.key === curKey) ?? params[0];

  const strip = createParamStrip(params, curKey, (nextKey) => {
    curKey = nextKey;
    activeParamKey[groupKey] = nextKey;
    curSpec = params.find((p) => p.key === nextKey) ?? params[0];
    dial.setSpec(curSpec);
  });
  const dial = createVernierDial(curSpec, {
    compact: true,
    onValueChange: () => strip.sync(curKey),
  });
  activeStrip = strip;
  activeDial = dial;

  const footer = document.createElement('div');
  footer.className = 'oms-sheet-footer oms-fade-on-scrub';
  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'oms-footer-btn';
  cancelBtn.textContent = 'Close';
  cancelBtn.onclick = () => closeSubSheet();

  const titleEl = document.createElement('span');
  titleEl.className = 'oms-footer-title';
  titleEl.textContent = title;

  const rightWrap = document.createElement('div');
  rightWrap.className = 'oms-footer-right';
  if (extraAction) {
    const auxBtn = document.createElement('button');
    auxBtn.type = 'button';
    auxBtn.className = 'oms-footer-btn oms-footer-aux';
    auxBtn.textContent = extraAction.label;
    auxBtn.onclick = () => {
      extraAction.onClick();
      setTimeout(() => {
        dial.sync();
        strip.sync(curKey);
      }, 40);
    };
    rightWrap.appendChild(auxBtn);
  }
  const doneBtn = document.createElement('button');
  doneBtn.type = 'button';
  doneBtn.className = 'oms-footer-btn is-accent';
  doneBtn.textContent = 'Done';
  doneBtn.onclick = () => closeSubSheet();
  rightWrap.appendChild(doneBtn);

  footer.append(cancelBtn, titleEl, rightWrap);
  dock.append(strip.el, dial.el, footer);

  subMode = groupKey;
  setSubsheetOpen(true);
  W().fxSheetClose?.();
}

function renderAdjustRoot(): void {
  const dock = ensureDock();
  dock.innerHTML = '';
  dock.hidden = false;
  activeStrip = null;
  activeDial = null;

  const row = document.createElement('div');
  row.className = 'oms-adjust-groups';
  row.setAttribute('role', 'list');

  for (const g of ADJUST_GROUPS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'oms-adjust-btn';
    btn.dataset.omsGroup = g.key;
    btn.innerHTML = `<span class="oms-adjust-ic">${g.icon}</span><span class="oms-adjust-lb">${g.label}</span>`;
    btn.onclick = () => openAdjustGroup(g.key);
    row.appendChild(btn);
  }
  dock.appendChild(row);
  subMode = null;
  setSubsheetOpen(false);
}

function renderFilmLab(): void {
  const dock = ensureDock();
  dock.innerHTML = '';
  dock.hidden = false;

  const printSel = document.getElementById('sel-print') as HTMLSelectElement | null;
  const grainFmtSel = document.getElementById('sel-grain-fmt') as HTMLSelectElement | null;
  const curPrint = printSel?.value || '';
  const curFmt = grainFmtSel?.value || '35mm';

  const topRow = document.createElement('div');
  topRow.className = 'oms-film-top oms-fade-on-scrub';

  const printGroup = document.createElement('div');
  printGroup.className = 'oms-seg-row';
  const prints: readonly [string, string][] = [
    ['', 'Auto'],
    ['kodak_print', 'Kodak Print'],
    ['fuji_print', 'Fuji Print'],
  ];
  for (const [val, label] of prints) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `oms-cat-tab${curPrint === val ? ' is-active' : ''}`;
    b.textContent = label;
    b.onclick = () => {
      if (printSel) {
        printSel.value = val;
        W().selectPrint?.(val);
      }
      printGroup.querySelectorAll('.oms-cat-tab').forEach((el) => {
        el.classList.toggle('is-active', el === b);
      });
    };
    printGroup.appendChild(b);
  }

  const fmtSelect = document.createElement('select');
  fmtSelect.className = 'oms-tonal-select';
  fmtSelect.setAttribute('aria-label', 'Film format');
  fmtSelect.innerHTML = `
    <option value="8mm">8mm</option>
    <option value="16mm">16mm</option>
    <option value="35mm">35mm</option>
    <option value="65mm">65mm</option>`;
  fmtSelect.value = curFmt;
  fmtSelect.onchange = () => {
    if (grainFmtSel) {
      grainFmtSel.value = fmtSelect.value;
      const tg = document.getElementById('tg-grain');
      if (tg && !tg.classList.contains('on')) tg.classList.add('on');
      W().fxUpdate?.();
    }
  };

  topRow.append(printGroup, fmtSelect);

  let curKey = activeParamKey.film || 'grain';
  let curSpec = FILM_PARAMS.find((p) => p.key === curKey) ?? FILM_PARAMS[0];

  const strip = createParamStrip(FILM_PARAMS, curKey, (nextKey) => {
    curKey = nextKey;
    activeParamKey.film = nextKey;
    curSpec = FILM_PARAMS.find((p) => p.key === nextKey) ?? FILM_PARAMS[0];
    dial.setSpec(curSpec);
  });
  const dial = createVernierDial(curSpec, {
    compact: true,
    onValueChange: () => strip.sync(curKey),
  });
  activeStrip = strip;
  activeDial = dial;

  dock.append(topRow, strip.el, dial.el);
  subMode = null;
  setSubsheetOpen(false);
}

function renderCropSheet(): void {
  const dock = ensureDock();
  dock.innerHTML = '';
  dock.hidden = false;
  activeStrip = null;
  activeDial = null;

  const w = W();
  if (!w.cropMode) {
    try {
      w.cropEnter?.();
    } catch {
      // safe if no photo loaded yet
    }
  }

  // Borderless 3-way transform strip (Straighten & Skew intentionally excluded per invariant)
  const xform = document.createElement('div');
  xform.className = 'oms-crop-xform oms-fade-on-scrub';
  const mkX = (label: string, iconSvg: string, fn: () => void) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'oms-xform-btn';
    b.innerHTML = `${iconSvg}<span>${label}</span>`;
    b.onclick = fn;
    return b;
  };
  xform.append(
    mkX('Rotate', OMS_ICONS.rotateCw, () => w.geomRotate?.(90)),
    mkX('Flip H', OMS_ICONS.flipH, () => w.geomFlip?.('h')),
    mkX('Flip V', OMS_ICONS.flipV, () => w.geomFlip?.('v')),
  );

  // Tonal dropdowns: Aspect Ratio (+ Landscape/Portrait swap) and Grid
  const arSel = document.getElementById('sel-crop-ar') as HTMLSelectElement | null;
  const gridSel = document.getElementById('sel-crop-grid') as HTMLSelectElement | null;

  const selectsRow = document.createElement('div');
  selectsRow.className = 'oms-crop-selects oms-fade-on-scrub';

  const arWrap = document.createElement('div');
  arWrap.className = 'oms-crop-ar-wrap';
  const arDropdown = document.createElement('select');
  arDropdown.className = 'oms-tonal-select';
  arDropdown.setAttribute('aria-label', 'Aspect ratio');
  arDropdown.innerHTML = `
    <option value="shot">As Shot</option>
    <option value="0">Free</option>
    <option value="1">1:1</option>
    <option value="1.25">4:5</option>
    <option value="1.5">3:2</option>
    <option value="1.3333">4:3</option>
    <option value="1.7778">16:9</option>`;
  arDropdown.value = arSel?.value || 'shot';
  arDropdown.onchange = () => {
    if (arSel) arSel.value = arDropdown.value;
    w.cropSetAspect?.(arDropdown.value);
  };

  let orientHoriz = true;
  const swapBtn = document.createElement('button');
  swapBtn.type = 'button';
  swapBtn.className = 'oms-icon-btn';
  swapBtn.setAttribute('aria-label', 'Swap orientation');
  swapBtn.title = 'Swap landscape / portrait';
  swapBtn.innerHTML = OMS_ICONS.swapOrient;
  swapBtn.onclick = () => {
    orientHoriz = !orientHoriz;
    w.cropSetOrientation?.(orientHoriz);
    swapBtn.classList.toggle('is-active', !orientHoriz);
  };
  arWrap.append(arDropdown, swapBtn);

  const gridDropdown = document.createElement('select');
  gridDropdown.className = 'oms-tonal-select';
  gridDropdown.setAttribute('aria-label', 'Crop grid');
  gridDropdown.innerHTML = `
    <option value="3x3">Rule of thirds</option>
    <option value="golden">Golden ratio</option>
    <option value="4x4">Center cross</option>
    <option value="off">Grid off</option>`;
  gridDropdown.value = gridSel?.value || '3x3';
  gridDropdown.onchange = () => {
    if (gridSel) gridSel.value = gridDropdown.value;
    w.cropSetGrid?.(gridDropdown.value);
  };
  selectsRow.append(arWrap, gridDropdown);

  // Footer: Cancel | CROP (+ Reset) | Apply
  const footer = document.createElement('div');
  footer.className = 'oms-sheet-footer oms-fade-on-scrub';
  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'oms-footer-btn';
  cancelBtn.textContent = 'Cancel';
  cancelBtn.onclick = () => {
    w.cropCancel?.();
    setTab('looks');
  };

  const centerWrap = document.createElement('div');
  centerWrap.className = 'oms-footer-center';
  const titleEl = document.createElement('span');
  titleEl.className = 'oms-footer-title';
  titleEl.textContent = 'CROP';
  const resetBtn = document.createElement('button');
  resetBtn.type = 'button';
  resetBtn.className = 'oms-footer-reset';
  resetBtn.textContent = 'Reset';
  resetBtn.onclick = () => w.geomReset?.();
  centerWrap.append(titleEl, resetBtn);

  const applyBtn = document.createElement('button');
  applyBtn.type = 'button';
  applyBtn.className = 'oms-footer-btn is-accent';
  applyBtn.textContent = 'Apply';
  applyBtn.onclick = () => {
    w.cropApply?.();
    setTab('looks');
  };

  footer.append(cancelBtn, centerWrap, applyBtn);
  dock.append(xform, selectsRow, footer);

  subMode = 'crop';
  setSubsheetOpen(true);
}

function openLookStrength(val: string, label: string): void {
  if (!isMobile()) return;
  const dock = ensureDock();
  dock.innerHTML = '';
  dock.hidden = false;

  const dh = getDehancerLook(val);
  const w = W();

  const header = document.createElement('div');
  header.className = 'oms-strength-head oms-fade-on-scrub';
  const meta = document.createElement('div');
  meta.className = 'oms-strength-meta';
  const nameRow = document.createElement('div');
  nameRow.className = 'oms-strength-title-row';
  const nm = document.createElement('strong');
  nm.textContent = dh ? dh.label : label;
  nameRow.appendChild(nm);
  if (dh) {
    const spec = document.createElement('span');
    spec.className = 'oms-stock-spec';
    spec.textContent = dh.stockSpec;
    nameRow.appendChild(spec);
  }
  meta.appendChild(nameRow);
  if (dh) {
    const desc = document.createElement('p');
    desc.textContent = dh.description;
    meta.appendChild(desc);
  }

  const favBtn = document.createElement('button');
  favBtn.type = 'button';
  favBtn.className = `oms-icon-btn${w.csIsFav?.(val) ? ' is-fav' : ''}`;
  favBtn.setAttribute('aria-label', 'Favourite look');
  favBtn.innerHTML = OMS_ICONS.heart;
  favBtn.onclick = () => {
    w.csToggleFav?.(null, val);
    favBtn.classList.toggle('is-fav', Boolean(w.csIsFav?.(val)));
  };
  header.append(meta, favBtn);

  const dial = createVernierDial(
    {
      key: 'lut-mix',
      label: 'Strength',
      sliderId: 'sl-lut-mix',
      defaultValue: 100,
      min: 0,
      max: 100,
      unit: '%',
    },
    { compact: true },
  );
  activeStrip = null;
  activeDial = dial;

  const footer = document.createElement('div');
  footer.className = 'oms-sheet-footer oms-fade-on-scrub';
  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'oms-footer-btn';
  cancelBtn.textContent = 'Close';
  cancelBtn.onclick = () => closeSubSheet();
  const doneBtn = document.createElement('button');
  doneBtn.type = 'button';
  doneBtn.className = 'oms-footer-btn is-accent';
  doneBtn.textContent = 'Done';
  doneBtn.onclick = () => closeSubSheet();
  footer.append(cancelBtn, document.createElement('span'), doneBtn);

  dock.append(header, dial.el, footer);
  subMode = 'look-strength';
  setSubsheetOpen(true);
}

/**
 * Injects the unified Eyedropper + Point Color mode bar + single-line ParamStrip
 * + slim Fuji vernier dial directly inside `.fx-ctrl[data-fxsec="hsl"]` so
 * `#hsl-hist` + `#hsl-chips` + `#sl-hsl-*` + `#sl-pc-*` all stay live in place.
 */
function ensureUnifiedHslBar(): void {
  const ffHsl = document.getElementById('ff-hsl');
  if (!ffHsl || document.getElementById('oms-hsl-unified')) return;

  const hist = document.getElementById('hsl-hist');
  if (hist && !hist.parentElement?.classList.contains('oms-hsl-hist-row')) {
    const row = document.createElement('div');
    row.className = 'oms-hsl-hist-row';
    hist.parentElement?.insertBefore(row, hist);
    row.appendChild(hist);

    const eyeBtn = document.createElement('button');
    eyeBtn.type = 'button';
    eyeBtn.className = 'oms-icon-btn oms-hsl-eye';
    eyeBtn.setAttribute('aria-label', 'Pick color from photo');
    eyeBtn.title = 'Pick point color from photo';
    eyeBtn.innerHTML = OMS_ICONS.eyedropper;
    eyeBtn.onclick = () => {
      mode = 'point';
      syncHslModeUI();
      W().pcEyedropper?.();
    };
    row.appendChild(eyeBtn);
  }

  const wrap = document.createElement('div');
  wrap.id = 'oms-hsl-unified';
  wrap.className = 'oms-hsl-unified';

  const modeRow = document.createElement('div');
  modeRow.className = 'oms-hsl-modes oms-fade-on-scrub';
  const bandBtn = document.createElement('button');
  bandBtn.type = 'button';
  bandBtn.className = 'oms-cat-tab is-active';
  bandBtn.textContent = 'Mixer';
  const pointBtn = document.createElement('button');
  pointBtn.type = 'button';
  pointBtn.className = 'oms-cat-tab';
  pointBtn.textContent = 'Point';
  const resetBtn = document.createElement('button');
  resetBtn.type = 'button';
  resetBtn.className = 'oms-footer-reset oms-hsl-reset';
  resetBtn.textContent = 'Reset';
  modeRow.append(bandBtn, pointBtn, resetBtn);

  const pcMirror = document.createElement('div');
  pcMirror.className = 'oms-pc-chips';
  pcMirror.hidden = true;

  let mode: 'band' | 'point' = 'band';
  let bandKey = 'hue';
  let pointKey = 'hue';

  const bandParams: readonly OmsParamSpec[] = [
    {
      key: 'hue',
      label: 'Hue',
      sliderId: 'sl-hsl-h',
      toggleId: 'tg-hsl',
      fieldsId: 'ff-hsl',
      defaultValue: 0,
      onInput: (v) => W().hslSlider?.('hue', v),
    },
    {
      key: 'sat',
      label: 'Sat',
      sliderId: 'sl-hsl-s',
      toggleId: 'tg-hsl',
      fieldsId: 'ff-hsl',
      defaultValue: 0,
      onInput: (v) => W().hslSlider?.('sat', v),
    },
    {
      key: 'lum',
      label: 'Lum',
      sliderId: 'sl-hsl-l',
      toggleId: 'tg-hsl',
      fieldsId: 'ff-hsl',
      defaultValue: 0,
      onInput: (v) => W().hslSlider?.('lum', v),
    },
  ];

  const pointParams: readonly OmsParamSpec[] = [
    {
      key: 'hue',
      label: 'Hue',
      sliderId: 'sl-pc-h',
      toggleId: 'tg-pointcolor',
      fieldsId: 'ff-pointcolor',
      defaultValue: 0,
      onInput: (v) => W().pcSlider?.('hue', v),
    },
    {
      key: 'sat',
      label: 'Sat',
      sliderId: 'sl-pc-s',
      toggleId: 'tg-pointcolor',
      fieldsId: 'ff-pointcolor',
      defaultValue: 0,
      onInput: (v) => W().pcSlider?.('sat', v),
    },
    {
      key: 'lum',
      label: 'Lum',
      sliderId: 'sl-pc-l',
      toggleId: 'tg-pointcolor',
      fieldsId: 'ff-pointcolor',
      defaultValue: 0,
      onInput: (v) => W().pcSlider?.('lum', v),
    },
    {
      key: 'range',
      label: 'Range',
      sliderId: 'sl-pc-r',
      toggleId: 'tg-pointcolor',
      fieldsId: 'ff-pointcolor',
      defaultValue: 35,
      min: 0,
      max: 100,
      onInput: (v) => W().pcSlider?.('range', v),
    },
  ];

  const strip = createParamStrip(bandParams, bandKey, (k) => {
    if (mode === 'band') bandKey = k;
    else pointKey = k;
    const list = mode === 'band' ? bandParams : pointParams;
    dial.setSpec(list.find((p) => p.key === k) ?? list[0]);
  });

  const dial = createVernierDial(bandParams[0], {
    compact: true,
    onValueChange: () => strip.sync(mode === 'band' ? bandKey : pointKey),
  });

  const syncHslModeUI = () => {
    bandBtn.classList.toggle('is-active', mode === 'band');
    pointBtn.classList.toggle('is-active', mode === 'point');
    pcMirror.hidden = mode !== 'point';
    if (mode === 'point') {
      const src = document.getElementById('pc-list');
      pcMirror.innerHTML = '';
      if (src?.children.length) {
        for (const child of Array.from(src.children)) {
          const clone = child.cloneNode(true) as HTMLButtonElement;
          clone.onclick = () => {
            (child as HTMLButtonElement).click();
            setTimeout(() => {
              syncHslModeUI();
              dial.sync();
              strip.sync(pointKey);
            }, 20);
          };
          pcMirror.appendChild(clone);
        }
      } else {
        const hint = document.createElement('span');
        hint.className = 'oms-pc-hint';
        hint.textContent = 'Tap eyedropper to pick any color from the photo';
        pcMirror.appendChild(hint);
      }
      strip.setParams(pointParams, pointKey);
      dial.setSpec(pointParams.find((p) => p.key === pointKey) ?? pointParams[0]);
    } else {
      strip.setParams(bandParams, bandKey);
      dial.setSpec(bandParams.find((p) => p.key === bandKey) ?? bandParams[0]);
    }
  };

  bandBtn.onclick = () => {
    mode = 'band';
    syncHslModeUI();
  };
  pointBtn.onclick = () => {
    mode = 'point';
    syncHslModeUI();
  };
  resetBtn.onclick = () => {
    if (mode === 'band') W().hslResetBand?.();
    else W().pcDelete?.();
    setTimeout(() => {
      syncHslModeUI();
      dial.sync();
    }, 30);
  };

  wrap.append(modeRow, pcMirror, strip.el, dial.el);
  ffHsl.appendChild(wrap);
}

function openAdjustGroup(group: string): void {
  activeTab = 'adjust';
  syncNavActive();
  const w = W();
  if (group === 'light') {
    renderParamSubSheet('LIGHT', 'light', LIGHT_PARAMS, {
      label: 'Auto',
      onClick: () => w.autoEnhance?.(),
    });
    return;
  }
  if (group === 'color') {
    renderParamSubSheet('COLOR', 'color', COLOR_PARAMS, {
      label: 'WB',
      onClick: () => w.wbEyedropper?.(),
    });
    return;
  }
  if (group === 'detail') {
    renderParamSubSheet('DETAIL', 'detail', DETAIL_PARAMS);
    return;
  }
  if (group === 'hsl') {
    ensureUnifiedHslBar();
  }
  if (dockEl) dockEl.hidden = true;
  subMode = 'external';
  setSubsheetOpen(true);
  w.fxSection?.(group);
}

function closeSubSheet(): void {
  const w = W();
  w.fxSheetClose?.();
  setSubsheetOpen(false);
  if (activeTab === 'adjust') {
    renderAdjustRoot();
  } else if (activeTab === 'film') {
    renderFilmLab();
  } else if (activeTab === 'crop') {
    activeTab = 'looks';
    syncNavActive();
    if (dockEl) dockEl.hidden = true;
    subMode = null;
  } else {
    if (dockEl) dockEl.hidden = true;
    subMode = null;
  }
}

function setTab(tab: OmsRootTab): void {
  const w = W();
  w.fxToolsClose?.();
  activeTab = tab;
  syncNavActive();

  if (tab === 'looks') {
    subMode = null;
    setSubsheetOpen(false);
    if (dockEl) dockEl.hidden = true;
    if (isMobile()) {
      w.fxSection?.('looks', true);
      document.body.classList.add('sheet-open');
    }
    return;
  }
  if (tab === 'adjust') {
    w.fxSheetClose?.();
    renderAdjustRoot();
    return;
  }
  if (tab === 'film') {
    w.fxSheetClose?.();
    renderFilmLab();
    return;
  }
  if (tab === 'crop') {
    w.fxSheetClose?.();
    renderCropSheet();
  }
}

function rebuildMobileNav(): void {
  const nav = document.getElementById('fx-mobile-nav');
  if (!nav || nav.dataset.omsBuilt === '1') return;
  nav.dataset.omsBuilt = '1';
  nav.classList.add('oms-fade-on-scrub');

  const tabs: readonly { id: string; tab: OmsRootTab; label: string; icon: string }[] = [
    { id: 'fx-nav-looks', tab: 'looks', label: 'Looks', icon: OMS_ICONS.aperture },
    { id: 'fx-nav-adjust', tab: 'adjust', label: 'Adjust', icon: OMS_ICONS.sliders },
    { id: 'fx-nav-film', tab: 'film', label: 'Film', icon: OMS_ICONS.filmRoll },
    { id: 'fx-nav-crop', tab: 'crop', label: 'Crop', icon: OMS_ICONS.crop },
  ];

  nav.innerHTML = `<div class="fx-nav-tabs oms-nav-4" role="tablist" aria-label="Editor tabs">${tabs
    .map(
      (t) =>
        `<button type="button" id="${t.id}" class="oms-nav-btn${t.tab === activeTab ? ' on' : ''}" role="tab" aria-selected="${t.tab === activeTab}" data-oms-tab="${t.tab}"><span class="fx-nav-ic">${t.icon}</span><span class="oms-nav-lb">${t.label}</span><i class="oms-nav-dot" aria-hidden="true"></i></button>`,
    )
    .join('')}</div>`;

  nav.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-oms-tab]');
    if (!btn?.dataset.omsTab) return;
    setTab(btn.dataset.omsTab as OmsRootTab);
  });
}

function enhanceActionAndDeskBars(): void {
  // Add crisp Export pill to mobile root header (#fx-actionbar)
  const actionBar = document.getElementById('fx-actionbar');
  if (actionBar && !document.getElementById('oms-header-export')) {
    actionBar.classList.add('oms-fade-on-scrub');
    const expBtn = document.createElement('button');
    expBtn.type = 'button';
    expBtn.id = 'oms-header-export';
    expBtn.className = 'oms-export-pill';
    expBtn.textContent = 'Export';
    expBtn.onclick = () => W().fxMobileExportSheet?.();
    actionBar.appendChild(expBtn);
  }

  // Add Palette style switcher button to desktop bar (#fx-deskbar-right)
  const deskRight = document.getElementById('fx-deskbar-right');
  if (deskRight && !document.getElementById('oms-desk-theme-btn')) {
    const themeBtn = document.createElement('button');
    themeBtn.type = 'button';
    themeBtn.id = 'oms-desk-theme-btn';
    themeBtn.className = 'fx-db fx-db-icon oms-desk-palette';
    themeBtn.title = 'Interface & toolbar styles';
    themeBtn.setAttribute('aria-label', 'Interface and toolbar styles');
    themeBtn.innerHTML = OMS_ICONS.palette;
    themeBtn.onclick = () => openOmsThemeModal();
    deskRight.insertBefore(themeBtn, deskRight.firstChild);
  }

  // Swap desktop Film rail icon to authentic 35mm film canister SVG
  const swapFilmIcon = () => {
    document
      .querySelectorAll('#fx-toolrail .fx-rail-btn[data-sec="film"] .fx-rail-ic, #fx-toolrail .fx-rail-btn[data-sec="grain"] .fx-rail-ic')
      .forEach((ic) => {
        if (ic.getAttribute('data-oms-film') === '1') return;
        ic.setAttribute('data-oms-film', '1');
        ic.innerHTML = OMS_ICONS.filmRoll;
      });
  };
  swapFilmIcon();
  const rail = document.getElementById('fx-toolrail');
  if (rail) {
    new MutationObserver(swapFilmIcon).observe(rail, { childList: true });
  }
}

function patchMobileMoreMenu(): void {
  const w = W() as OmsLegacyWindow & { fxMoreMenu?: (...args: unknown[]) => void };
  const origMore = w.fxMoreMenu;
  if (!origMore || (origMore as { __omsPatched?: boolean }).__omsPatched) return;

  const wrapped = function (this: unknown, ...args: unknown[]) {
    origMore.apply(this, args);
    if (!isMobile()) return;
    setTimeout(() => {
      const host = document.querySelector('.phone-dialog .phone-dialog-content');
      if (!host || host.querySelector('[data-oms-styles]')) return;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn bgh';
      btn.dataset.omsStyles = '1';
      btn.textContent = 'Interface & toolbar styles';
      btn.onclick = () => {
        document.querySelector('.phone-dialog')?.remove();
        openOmsThemeModal();
      };
      host.insertBefore(btn, host.firstChild);
    }, 0);
  };
  (wrapped as { __omsPatched?: boolean }).__omsPatched = true;
  w.fxMoreMenu = wrapped;
}

export function initOmsShell(): void {
  installGlobalScrubFade();
  const boot = () => {
    rebuildMobileNav();
    rebuildFloatingCornerPills();
    enhanceActionAndDeskBars();
    ensureUnifiedHslBar();
    patchMobileMoreMenu();

    // Sync dial if external scripts modify sliders
    document.addEventListener('change', (e) => {
      const t = e.target as HTMLElement | null;
      if (t?.classList.contains('fx-slider')) {
        activeDial?.sync();
        activeStrip?.sync();
      }
    });

    // Expose hook for Looks gallery active-look tap → Look Strength sheet
    const w = W();
    w.omsOpenLookStrength = openLookStrength;
    w.omsShell = {
      setTab,
      openAdjustGroup,
      closeSubSheet,
      getState: () => ({ tab: activeTab, subMode }),
    };

    // Hide subsheet floating pills whenever body loses sheet-open externally
    new MutationObserver(() => {
      if (subMode === 'external' && !document.body.classList.contains('sheet-open')) {
        subMode = null;
        setSubsheetOpen(false);
        if (activeTab === 'adjust') renderAdjustRoot();
        else if (activeTab === 'film') renderFilmLab();
      }
    }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
}
