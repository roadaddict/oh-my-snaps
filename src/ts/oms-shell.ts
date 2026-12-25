/**
 * Oh My Snaps unified 4-tab editor shell (Mobile + Desktop 360px right inspector).
 *
 * Ports all screens from the scaffolding repository onto Oh My Snaps' existing
 * high-performance WebGL2 shader pipeline (`FXR`), 33³ binary LUTs, and OPFS
 * storage with ZERO tech stack changes and ZERO per-drag GPU readbacks:
 *   - Unified Top Bar (`< Gallery` | Undo · Redo · Compare · Histogram · ••• | Export)
 *   - 4-tab Root Navigation (Looks · Adjust · Film · Crop) in 6 live styles
 *   - Focused Sub-Sheets with snapshot-backed `× Cancel | TITLE ↺ | [✓ Done]` footer:
 *       Light · Curves · Color · HSL (unified 48-bar card) · Wheels (single wheel)
 *       Detail · Masks · Spot Heal · Look Strength · Crop
 *   - Film Lab (Print medium + 35mm format + 9 chemistry dials + Reset)
 *   - Clean More Sheet (with `.phone-dialog-content` compat + Frame details + History)
 *   - Clean Export Sheet (Web/Social/Full + JPEG/WebP/PNG + Quality vernier + live estimate)
 */

import { getDehancerLook } from './dehancer/dehancer-looks.ts';
import {
  getActiveTheme,
  getActiveToolbar,
  OMS_ICONS,
  openOmsThemeModal,
  TOOLBAR_STYLES,
  UI_THEMES,
} from './oms-theme.ts';
import {
  createParamStrip,
  createVernierDial,
  installGlobalScrubFade,
  type OmsParamSpec,
  type OmsParamStripController,
  type OmsVernierController,
} from './oms-vernier.ts';

type OmsRootTab = 'looks' | 'adjust' | 'film' | 'crop';
type OmsSubMode =
  | null
  | 'light'
  | 'curves'
  | 'color'
  | 'detail'
  | 'wheels'
  | 'hsl'
  | 'masks'
  | 'retouch'
  | 'look-strength'
  | 'crop'
  | 'external';
type WheelZone = 'lift' | 'gamma' | 'gain';
type CurveCh = 'm' | 'r' | 'g' | 'b';

interface WheelEntry {
  h: number;
  s: number;
  l: number;
}

interface MaskEntry {
  id?: string;
  name?: string;
  type: string;
  origin?: string;
  invert?: boolean;
  hidden?: boolean;
  feather?: number;
  exp?: number;
  con?: number;
  temp?: number;
  sat?: number;
}

interface HistoryEntry {
  j?: string;
  label?: string;
  ts?: number;
}

interface OmsLegacyWindow extends Window {
  fxSection?: (name: string, noSheet?: boolean) => void;
  fxSheetClose?: () => void;
  fxToolsClose?: () => void;
  fxUndo?: () => void;
  fxRedo?: () => void;
  fxUpdate?: () => void;
  fxMobileExportSheet?: () => void;
  fxMoreMenu?: (...args: unknown[]) => void;
  fxHistoryPush?: () => void;
  fxHistory?: HistoryEntry[];
  fxHistIdx?: number;
  fxHistOn?: boolean;
  _fxHistoryTransition?: (from: number, to: number) => Promise<void>;
  fxSyncTopbarDisabled?: () => void;
  toggleHist?: () => void;
  csToggleHist?: () => void;
  fxImg?: HTMLImageElement | HTMLCanvasElement | ImageBitmap | null;
  fxWork?: HTMLCanvasElement | null;
  fxImages?: Array<{ name?: string; width?: number; height?: number; exif?: Record<string, unknown> }>;
  fxCompare?: boolean;
  fxResetAll?: () => void;
  getUISnapshot?: () => unknown;
  applyUISnapshot?: (snap: unknown) => void;
  bakeCurves?: () => void;
  drawCurveEditor?: () => void;
  curveEval?: (pts: number[][]) => (x: number) => number;
  curveSetCh?: (ch: CurveCh) => void;
  curveChanged?: () => void;
  curveResetAll?: () => void;
  curveCh?: CurveCh;
  pcEyedropper?: () => void;
  pcSlider?: (key: string, v: number) => void;
  pcDelete?: () => void;
  hslSlider?: (key: string, v: number) => void;
  hslSetBand?: (band: string, silent?: boolean) => void;
  hslResetBand?: () => void;
  hslResetAll?: () => void;
  hslHistCompute?: (n?: number) => number[];
  hslBand?: string;
  wheelChanged?: () => void;
  wheelReset?: (zone: WheelZone) => void;
  wheelResetAll?: () => void;
  wheelLumChanged?: (zone: WheelZone, v: number) => void;
  selectPrint?: (v: string) => void;
  mskAdd?: (type: string) => MaskEntry | undefined;
  mskRebuild?: () => void;
  mskSel?: number;
  mskPreviewMode?: string;
  mskSetPreviewMode?: (v: string) => void;
  healClear?: () => void;
  healControlInput?: () => void;
  healControlCommit?: () => void;
  healOverlaySync?: () => void;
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
  renderPreview?: () => void;
  exportFX?: () => Promise<unknown>;
  colorMatchOpen?: () => void;
  MobileLibrary?: {
    open?: () => Promise<unknown>;
    flush?: () => Promise<unknown>;
    currentId?: string | null;
    getPhoto?: (id: string) => Promise<{ name?: string; flag?: string } | undefined>;
  };
  MobileUI?: {
    esc?: (s: string) => string;
  };
  toast?: (msg: string) => void;
  csIsFav?: (val: string) => boolean;
  csToggleFav?: (cell: HTMLElement | null, val: string) => void;
  fxState?: {
    wheels?: Record<WheelZone, WheelEntry>;
    curves?: Record<CurveCh, number[][]>;
    hsl?: { hue?: Record<string, number>; sat?: Record<string, number>; lum?: Record<string, number> };
    masks?: MaskEntry[];
    heal?: unknown[];
  };
  omsOpenLookStrength?: (val: string, label: string) => void;
  omsOpenMoreSheet?: () => void;
  omsOpenExportSheet?: () => void;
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
  { key: 'retouch', label: 'Spot Heal', icon: OMS_ICONS.heal },
];

const HSL_SWATCHES: readonly { band: string; hex: string; deg: number }[] = [
  { band: 'Red', hex: '#a93b37', deg: 4 },
  { band: 'Orange', hex: '#d87534', deg: 23 },
  { band: 'Yellow', hex: '#e2b93b', deg: 52 },
  { band: 'Green', hex: '#54b761', deg: 125 },
  { band: 'Aqua', hex: '#3d9589', deg: 176 },
  { band: 'Blue', hex: '#3c67b6', deg: 218 },
  { band: 'Purple', hex: '#6c42a3', deg: 272 },
  { band: 'Magenta', hex: '#993e6d', deg: 325 },
];

const CURVE_PRESETS: readonly { label: string; pts: number[][] }[] = [
  { label: 'Linear', pts: [[0, 0], [0.25, 0.25], [0.5, 0.5], [0.75, 0.75], [1, 1]] },
  { label: 'Film S', pts: [[0, 0.04], [0.25, 0.2], [0.5, 0.52], [0.75, 0.8], [1, 0.96]] },
  { label: 'Matte', pts: [[0, 0.12], [0.25, 0.27], [0.5, 0.52], [0.75, 0.76], [1, 0.94]] },
  { label: 'Punch', pts: [[0, 0], [0.25, 0.16], [0.5, 0.5], [0.75, 0.84], [1, 1]] },
];

let activeTab: OmsRootTab = 'looks';
let subMode: OmsSubMode = null;
let dockEl: HTMLElement | null = null;
let deskNavEl: HTMLElement | null = null;
let floatWrapEl: HTMLElement | null = null;
let subSheetSnapshot: unknown = null;
let copiedRecipeJson: string | null = null;
let activeParamKey: Record<string, string> = {
  light: 'exp',
  color: 'temp',
  detail: 'sharp',
  film: 'grain',
};

let activeStrip: OmsParamStripController | null = null;
let activeDial: OmsVernierController | null = null;

function isLibTest(): boolean {
  return /[?&]libtest=1/.test(location.search);
}

function isMobile(): boolean {
  return document.body.classList.contains('mobile-fx');
}

function isUnified(): boolean {
  return document.body.classList.contains('oms-unified');
}

function escHtml(s: string): string {
  const m = W().MobileUI?.esc;
  if (m) return m(s);
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] || c);
}

function captureSubSheetSnapshot(): void {
  try {
    const snap = W().getUISnapshot?.();
    subSheetSnapshot = snap ? JSON.parse(JSON.stringify(snap)) : null;
  } catch {
    subSheetSnapshot = null;
  }
}

function revertSubSheetSnapshot(): void {
  const w = W();
  if (subSheetSnapshot && w.applyUISnapshot) {
    try {
      w.applyUISnapshot(subSheetSnapshot);
      w.fxUpdate?.();
    } catch {
      // safe fallback
    }
  }
  subSheetSnapshot = null;
  closeSubSheet();
}

function commitSubSheet(): void {
  subSheetSnapshot = null;
  W().fxHistoryPush?.();
  closeSubSheet();
}

function setSubsheetOpen(open: boolean): void {
  const show = open && isUnified();
  document.body.classList.toggle('oms-subsheet-open', show);
  if (floatWrapEl) {
    floatWrapEl.hidden = !show;
    const redoBtn = floatWrapEl.querySelector<HTMLButtonElement>('[data-oms-act="redo"]');
    if (redoBtn) {
      const w = W();
      const canRedo = (w.fxHistIdx ?? 0) < ((w.fxHistory?.length ?? 1) - 1);
      redoBtn.hidden = !canRedo;
    }
    const cmpBtn = floatWrapEl.querySelector<HTMLButtonElement>('[data-oms-act="compare"]');
    if (cmpBtn) {
      cmpBtn.hidden = subMode === 'crop';
      cmpBtn.classList.toggle('is-active', Boolean(W().fxCompare));
    }
  }
}

function syncNavActive(): void {
  document.querySelectorAll<HTMLButtonElement>('[data-oms-tab]').forEach((btn) => {
    const tab = btn.dataset.omsTab as OmsRootTab;
    const on = tab === activeTab;
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-selected', String(on));
  });
  document.body.dataset.omsTab = activeTab;
}

function buildNavHtml(prefix: string): string {
  const tabs: readonly { id: string; tab: OmsRootTab; label: string; icon: string }[] = [
    { id: `${prefix}-looks`, tab: 'looks', label: 'Looks', icon: OMS_ICONS.aperture },
    { id: `${prefix}-adjust`, tab: 'adjust', label: 'Adjust', icon: OMS_ICONS.sliders },
    { id: `${prefix}-film`, tab: 'film', label: 'Film', icon: OMS_ICONS.filmRoll },
    { id: `${prefix}-crop`, tab: 'crop', label: 'Crop', icon: OMS_ICONS.crop },
  ];
  return `<div class="fx-nav-tabs oms-nav-4" role="tablist" aria-label="Editor tabs">${tabs
    .map(
      (t) =>
        `<button type="button" id="${t.id}" class="oms-nav-btn${t.tab === activeTab ? ' on' : ''}" role="tab" aria-selected="${t.tab === activeTab}" data-oms-tab="${t.tab}"><span class="fx-nav-ic">${t.icon}</span><span class="oms-nav-lb">${t.label}</span><i class="oms-nav-dot" aria-hidden="true"></i></button>`,
    )
    .join('')}</div>`;
}

function buildSubSheetFooter(opts: {
  title: string;
  onCancel: () => void;
  onDone: () => void;
  onReset?: () => void;
  doneLabel?: string;
}): HTMLElement {
  const footer = document.createElement('div');
  footer.className = 'oms-sheet-footer oms-fade-on-scrub';

  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'oms-footer-cancel';
  cancelBtn.innerHTML = `${OMS_ICONS.x}<span>Cancel</span>`;
  cancelBtn.onclick = opts.onCancel;

  const center = document.createElement('div');
  center.className = 'oms-footer-center';
  const titleEl = document.createElement('span');
  titleEl.className = 'oms-footer-title';
  titleEl.textContent = opts.title;
  center.appendChild(titleEl);
  if (opts.onReset) {
    const rst = document.createElement('button');
    rst.type = 'button';
    rst.className = 'oms-footer-reset-ic';
    rst.setAttribute('aria-label', `Reset ${opts.title}`);
    rst.title = `Reset ${opts.title}`;
    rst.innerHTML = OMS_ICONS.rotateCcw;
    rst.onclick = opts.onReset;
    center.appendChild(rst);
  }

  const doneBtn = document.createElement('button');
  doneBtn.type = 'button';
  doneBtn.className = 'oms-footer-done';
  doneBtn.innerHTML = `${OMS_ICONS.check}<span>${opts.doneLabel ?? 'Done'}</span>`;
  doneBtn.onclick = opts.onDone;

  footer.append(cancelBtn, center, doneBtn);
  return footer;
}

/**
 * Minimal floating corner pills shown in focused sub-sheet mode:
 * top-left = Undo (+ conditional Redo), top-right = Split Compare (hidden in Crop).
 */
function rebuildFloatingCornerPills(): void {
  const canvasWrap = document.querySelector('.fx-canvas-wrap') as HTMLElement | null;
  if (!canvasWrap || document.getElementById('oms-float-controls')) return;

  const wrap = document.createElement('div');
  wrap.id = 'oms-float-controls';
  wrap.hidden = true;
  wrap.innerHTML = `
    <div class="oms-float-tl oms-fade-on-scrub">
      <button type="button" class="oms-float-pill" data-oms-act="undo" aria-label="Undo">${OMS_ICONS.undo}</button>
      <button type="button" class="oms-float-pill" data-oms-act="redo" aria-label="Redo" hidden>${OMS_ICONS.redo}</button>
    </div>
    <div class="oms-float-tr oms-fade-on-scrub">
      <button type="button" class="oms-float-pill" data-oms-act="compare" aria-label="Compare original">${OMS_ICONS.compare}</button>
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
    }
    const redoBtn = wrap.querySelector<HTMLButtonElement>('[data-oms-act="redo"]');
    if (redoBtn) redoBtn.hidden = (w.fxHistIdx ?? 0) >= ((w.fxHistory?.length ?? 1) - 1);
  });

  canvasWrap.appendChild(wrap);
  floatWrapEl = wrap;
}

function ensureDock(): HTMLElement {
  if (dockEl) return dockEl;
  const panel = document.querySelector('.fx-panel') as HTMLElement | null;
  const nav = document.getElementById('fx-mobile-nav');
  const el = document.createElement('div');
  el.id = 'oms-dock';
  el.className = 'oms-dock oms-dock-scrub-clear';
  el.hidden = true;
  if (!isMobile() && panel) {
    panel.appendChild(el);
  } else if (nav?.parentElement) {
    nav.parentElement.insertBefore(el, nav);
  } else {
    document.body.appendChild(el);
  }
  dockEl = el;
  return el;
}

function placeDockForViewport(): void {
  if (!dockEl) return;
  const panel = document.querySelector('.fx-panel') as HTMLElement | null;
  const nav = document.getElementById('fx-mobile-nav');
  if (!isMobile() && panel && dockEl.parentElement !== panel) {
    panel.appendChild(dockEl);
  } else if (isMobile() && nav?.parentElement && dockEl.parentElement !== nav.parentElement) {
    nav.parentElement.insertBefore(dockEl, nav);
  }
}

function ensureDesktopNav(): void {
  const panel = document.querySelector('.fx-panel') as HTMLElement | null;
  if (!panel || document.getElementById('oms-desk-nav')) return;
  const nav = document.createElement('nav');
  nav.id = 'oms-desk-nav';
  nav.className = 'oms-desk-nav oms-fade-on-scrub';
  nav.setAttribute('aria-label', 'Editor tools');
  nav.innerHTML = buildNavHtml('oms-dnav');
  nav.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-oms-tab]');
    if (!btn?.dataset.omsTab) return;
    setTab(btn.dataset.omsTab as OmsRootTab);
  });
  panel.insertBefore(nav, panel.firstChild);
  deskNavEl = nav;
}

function renderParamSubSheet(
  title: string,
  groupKey: 'light' | 'color' | 'detail',
  params: readonly OmsParamSpec[],
): void {
  captureSubSheetSnapshot();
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

  const footer = buildSubSheetFooter({
    title,
    onCancel: revertSubSheetSnapshot,
    onDone: commitSubSheet,
    onReset: () => {
      for (const p of params) {
        const input = document.getElementById(p.sliderId) as HTMLInputElement | null;
        if (input) input.value = String(p.defaultValue ?? 0);
      }
      W().fxUpdate?.();
      dial.sync();
      strip.sync(curKey);
    },
  });

  dock.append(strip.el, dial.el, footer);
  subMode = groupKey;
  setSubsheetOpen(true);
  W().fxSheetClose?.();
}

function isGroupModified(key: string): boolean {
  const w = W();
  const num = (id: string) => parseFloat((document.getElementById(id) as HTMLInputElement | null)?.value || '0') || 0;
  if (key === 'light') return LIGHT_PARAMS.some((p) => Math.abs(num(p.sliderId) - (p.defaultValue ?? 0)) > 0.01);
  if (key === 'color') return COLOR_PARAMS.some((p) => Math.abs(num(p.sliderId) - (p.defaultValue ?? 0)) > 0.01);
  if (key === 'detail') return DETAIL_PARAMS.some((p) => Math.abs(num(p.sliderId) - (p.defaultValue ?? 0)) > 0.01);
  if (key === 'wheels') {
    const wh = w.fxState?.wheels;
    return Boolean(wh && (['lift', 'gamma', 'gain'] as WheelZone[]).some((z) => wh[z].s > 0.01 || Math.abs(wh[z].l) > 0.5));
  }
  if (key === 'hsl') {
    const h = w.fxState?.hsl;
    return Boolean(h && (Object.values(h.hue || {}).some(Boolean) || Object.values(h.sat || {}).some(Boolean) || Object.values(h.lum || {}).some(Boolean)));
  }
  if (key === 'local') return (w.fxState?.masks?.length ?? 0) > 0;
  if (key === 'retouch') return (w.fxState?.heal?.length ?? 0) > 0;
  if (key === 'curves') {
    const c = w.fxState?.curves;
    if (!c) return false;
    return (['m', 'r', 'g', 'b'] as CurveCh[]).some((ch) =>
      (c[ch] || []).some(([x, y]) => Math.abs(x - y) > 0.01),
    );
  }
  return false;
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
    const mod = isGroupModified(g.key);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `oms-adjust-btn${mod ? ' is-mod' : ''}`;
    btn.dataset.omsGroup = g.key;
    btn.innerHTML = `<span class="oms-adjust-ic">${g.icon}<i class="oms-adjust-dot" aria-hidden="true"></i></span><span class="oms-adjust-lb">${g.label}</span>`;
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

  const printLabel = document.createElement('span');
  printLabel.className = 'oms-film-label';
  printLabel.textContent = 'PRINT';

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

  const resetBtn = document.createElement('button');
  resetBtn.type = 'button';
  resetBtn.className = 'oms-film-reset-btn';
  resetBtn.setAttribute('aria-label', 'Reset Film Lab');
  resetBtn.title = 'Reset Film Lab';
  resetBtn.innerHTML = OMS_ICONS.rotateCcw;
  resetBtn.onclick = () => {
    if (printSel) {
      printSel.value = '';
      W().selectPrint?.('');
    }
    printGroup.querySelectorAll('.oms-cat-tab').forEach((el, i) => {
      el.classList.toggle('is-active', i === 0);
    });
    for (const p of FILM_PARAMS) {
      const inp = document.getElementById(p.sliderId) as HTMLInputElement | null;
      if (inp) inp.value = String(p.defaultValue ?? 0);
      if (p.toggleDriven && p.toggleId) {
        document.getElementById(p.toggleId)?.classList.remove('on');
      }
    }
    W().fxUpdate?.();
    W().fxHistoryPush?.();
    dial.sync();
    strip.sync(curKey);
  };

  topRow.append(printLabel, printGroup, fmtSelect, resetBtn);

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

/**
 * Interactive Tone Curve Sub-Sheet matching ToneCurveEditor.tsx.
 */
function renderCurvesSubSheet(): void {
  captureSubSheetSnapshot();
  const dock = ensureDock();
  dock.innerHTML = '';
  dock.hidden = false;
  activeStrip = null;
  activeDial = null;

  const w = W();
  const channels: readonly { id: CurveCh; label: string; color: string }[] = [
    { id: 'm', label: 'RGB', color: '#F7F5F0' },
    { id: 'r', label: 'R', color: '#EF4444' },
    { id: 'g', label: 'G', color: '#22C55E' },
    { id: 'b', label: 'B', color: '#3B82F6' },
  ];
  let activeCh: CurveCh = 'm';
  const ensureCurvesOn = () => {
    const tg = document.getElementById('tg-curves');
    if (tg && !tg.classList.contains('on')) tg.classList.add('on');
  };
  const getPts = (): number[][] => {
    const c = w.fxState?.curves;
    if (c && Array.isArray(c[activeCh]) && c[activeCh].length >= 2) {
      return c[activeCh];
    }
    return [[0, 0], [0.25, 0.25], [0.5, 0.5], [0.75, 0.75], [1, 1]];
  };

  const topRow = document.createElement('div');
  topRow.className = 'oms-curve-top oms-fade-on-scrub';

  const chTabs = document.createElement('div');
  chTabs.className = 'oms-curve-chs';
  for (const ch of channels) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `oms-curve-ch${ch.id === activeCh ? ' is-active' : ''}`;
    b.dataset.ch = ch.id;
    b.style.setProperty('--ch-color', ch.color);
    b.textContent = ch.label;
    b.onclick = () => {
      activeCh = ch.id;
      w.curveSetCh?.(ch.id);
      chTabs.querySelectorAll('.oms-curve-ch').forEach((el) => el.classList.toggle('is-active', el === b));
      drawSvg();
    };
    chTabs.appendChild(b);
  }

  const presetRow = document.createElement('div');
  presetRow.className = 'oms-curve-presets';
  for (const pr of CURVE_PRESETS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'oms-curve-preset';
    b.textContent = pr.label;
    b.onclick = () => {
      ensureCurvesOn();
      if (w.fxState?.curves) {
        w.fxState.curves[activeCh] = pr.pts.map(([x, y]) => [x, y]);
      }
      w.curveChanged?.();
      drawSvg();
    };
    presetRow.appendChild(b);
  }
  topRow.append(chTabs, presetRow);

  const VW = 240;
  const VH = 128;
  const box = document.createElement('div');
  box.className = 'oms-curve-box';
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${VW} ${VH}`);
  svg.setAttribute('class', 'oms-curve-svg');

  // 4x4 grid + diagonal
  for (const r of [0.25, 0.5, 0.75]) {
    const vLine = document.createElementNS(svgNS, 'line');
    vLine.setAttribute('x1', String(r * VW));
    vLine.setAttribute('y1', '0');
    vLine.setAttribute('x2', String(r * VW));
    vLine.setAttribute('y2', String(VH));
    vLine.setAttribute('stroke', 'rgba(255,255,255,0.08)');
    const hLine = document.createElementNS(svgNS, 'line');
    hLine.setAttribute('x1', '0');
    hLine.setAttribute('y1', String(r * VH));
    hLine.setAttribute('x2', String(VW));
    hLine.setAttribute('y2', String(r * VH));
    hLine.setAttribute('stroke', 'rgba(255,255,255,0.08)');
    svg.append(vLine, hLine);
  }
  const diag = document.createElementNS(svgNS, 'line');
  diag.setAttribute('x1', '0');
  diag.setAttribute('y1', String(VH));
  diag.setAttribute('x2', String(VW));
  diag.setAttribute('y2', '0');
  diag.setAttribute('stroke', 'rgba(255,255,255,0.16)');
  diag.setAttribute('stroke-dasharray', '3 3');
  svg.appendChild(diag);

  const pathEl = document.createElementNS(svgNS, 'path');
  pathEl.setAttribute('fill', 'none');
  pathEl.setAttribute('stroke-width', '2.2');
  pathEl.setAttribute('stroke-linecap', 'round');
  svg.appendChild(pathEl);

  const knotsLayer = document.createElementNS(svgNS, 'g');
  svg.appendChild(knotsLayer);

  const axisLabels = document.createElement('div');
  axisLabels.className = 'oms-curve-axis';
  axisLabels.innerHTML = '<span>BLACKS</span><span>SHADOWS</span><span>MIDS</span><span>HIGHS</span><span>WHITES</span>';
  box.append(svg, axisLabels);

  let dragIdx = -1;
  const drawSvg = () => {
    const pts = getPts();
    const chMeta = channels.find((c) => c.id === activeCh) ?? channels[0];
    pathEl.setAttribute('stroke', chMeta.color);
    const ev = w.curveEval?.(pts);
    const cmds: string[] = [];
    for (let i = 0; i <= 60; i++) {
      const t = i / 60;
      const y = ev ? ev(t) : t;
      cmds.push(`${i === 0 ? 'M' : 'L'} ${(t * VW).toFixed(2)} ${(VH - Math.max(0, Math.min(1, y)) * VH).toFixed(2)}`);
    }
    pathEl.setAttribute('d', cmds.join(' '));

    knotsLayer.innerHTML = '';
    pts.forEach(([px, py], idx) => {
      const g = document.createElementNS(svgNS, 'g');
      g.setAttribute('transform', `translate(${(px * VW).toFixed(1)}, ${((1 - py) * VH).toFixed(1)})`);
      g.style.cursor = 'grab';
      const hit = document.createElementNS(svgNS, 'circle');
      hit.setAttribute('r', '14');
      hit.setAttribute('fill', 'transparent');
      const dot = document.createElementNS(svgNS, 'circle');
      dot.setAttribute('r', dragIdx === idx ? '6' : '4.5');
      dot.setAttribute('fill', '#09090D');
      dot.setAttribute('stroke', dragIdx === idx ? 'var(--oms-accent)' : chMeta.color);
      dot.setAttribute('stroke-width', '2');
      g.append(hit, dot);
      g.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        dragIdx = idx;
        try {
          svg.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
        drawSvg();
      });
      g.addEventListener('dblclick', () => {
        const list = getPts();
        if (idx > 0 && idx < list.length - 1) {
          list.splice(idx, 1);
          w.curveChanged?.();
          drawSvg();
        }
      });
      knotsLayer.appendChild(g);
    });
  };

  svg.addEventListener('pointermove', (e) => {
    if (dragIdx < 0) return;
    const rect = svg.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, 1 - (e.clientY - rect.top) / rect.height));
    const pts = getPts();
    ensureCurvesOn();
    if (dragIdx === 0) pts[0] = [0, ny];
    else if (dragIdx === pts.length - 1) pts[pts.length - 1] = [1, ny];
    else {
      const minX = pts[dragIdx - 1][0] + 0.04;
      const maxX = pts[dragIdx + 1][0] - 0.04;
      pts[dragIdx] = [Math.max(minX, Math.min(maxX, nx)), ny];
    }
    w.curveChanged?.();
    drawSvg();
  });
  const endCurve = () => {
    if (dragIdx < 0) return;
    dragIdx = -1;
    drawSvg();
  };
  svg.addEventListener('pointerup', endCurve);
  svg.addEventListener('pointercancel', endCurve);

  const footer = buildSubSheetFooter({
    title: 'CURVES',
    onCancel: revertSubSheetSnapshot,
    onDone: commitSubSheet,
    onReset: () => {
      w.curveResetAll?.();
      drawSvg();
    },
  });

  dock.append(topRow, box, footer);
  drawSvg();
  subMode = 'curves';
  setSubsheetOpen(true);
  w.fxSheetClose?.();
}

/**
 * Single-wheel focused Color Grading sub-sheet matching Screenshot 13.10.21.
 */
function renderWheelsSubSheet(): void {
  captureSubSheetSnapshot();
  const dock = ensureDock();
  dock.innerHTML = '';
  dock.hidden = false;
  activeStrip = null;

  const w = W();
  const zones: readonly { id: WheelZone; label: string }[] = [
    { id: 'lift', label: 'Shadows' },
    { id: 'gamma', label: 'Midtones' },
    { id: 'gain', label: 'Highlights' },
  ];
  let activeZone: WheelZone = 'lift';

  const tabsRow = document.createElement('div');
  tabsRow.className = 'oms-wheel-tabs oms-fade-on-scrub';
  const bodyRow = document.createElement('div');
  bodyRow.className = 'oms-wheel-body';

  const cv = document.createElement('canvas');
  cv.width = 224;
  cv.height = 224;
  cv.className = 'oms-wheel-canvas';
  cv.setAttribute('aria-label', 'Color grading wheel');

  const rightCol = document.createElement('div');
  rightCol.className = 'oms-wheel-right';

  const tintLabel = document.createElement('div');
  tintLabel.className = 'oms-wheel-tint tabular-nums';

  const ensureWheelsOn = () => {
    const tg = document.getElementById('tg-wheels');
    if (tg && !tg.classList.contains('on')) {
      tg.classList.add('on');
      document.getElementById('ff-wheels')?.classList.remove('ff-off');
    }
  };

  const makeLumaSpec = (z: WheelZone): OmsParamSpec => ({
    key: `wheel-${z}`,
    label: 'Luma',
    sliderId: `sl-wheel-${z}-l`,
    toggleId: 'tg-wheels',
    fieldsId: 'ff-wheels',
    defaultValue: 0,
    min: -100,
    max: 100,
    onInput: (v) => {
      ensureWheelsOn();
      w.wheelLumChanged?.(z, v);
    },
  });

  const lumaDial = createVernierDial(makeLumaSpec(activeZone), {
    compact: true,
    insetLabel: 'LUMA',
  });
  activeDial = lumaDial;

  rightCol.append(tintLabel, lumaDial.el);
  bodyRow.append(cv, rightCol);

  const getZoneEntry = (z: WheelZone): WheelEntry => w.fxState?.wheels?.[z] ?? { h: 0, s: 0, l: 0 };

  const drawInteractiveWheel = () => {
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    const size = cv.width;
    const cx = size / 2;
    const cy = size / 2;
    const R = size / 2 - 4;
    ctx.clearRect(0, 0, size, size);

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.clip();

    if (typeof ctx.createConicGradient === 'function') {
      const cg = ctx.createConicGradient(0, cx, cy);
      for (let i = 0; i <= 12; i++) {
        cg.addColorStop(i / 12, `hsl(${(i / 12) * 360}, 80%, 56%)`);
      }
      ctx.fillStyle = cg;
      ctx.fillRect(0, 0, size, size);
    }
    const rg = ctx.createRadialGradient(cx, cy, 0, cx, cy, R);
    rg.addColorStop(0, 'rgba(130, 140, 148, 0.92)');
    rg.addColorStop(0.55, 'rgba(120, 128, 134, 0.25)');
    rg.addColorStop(1, 'rgba(0, 0, 0, 0.08)');
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, size, size);

    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cx, cy - R * 0.8);
    ctx.lineTo(cx, cy + R * 0.8);
    ctx.moveTo(cx - R * 0.8, cy);
    ctx.lineTo(cx + R * 0.8, cy);
    ctx.stroke();
    ctx.restore();

    const cur = getZoneEntry(activeZone);
    const rad = (cur.h * Math.PI) / 180;
    const px = cx + cur.s * R * Math.cos(rad);
    const py = cy - cur.s * R * Math.sin(rad);

    ctx.beginPath();
    ctx.arc(px, py, 14, 0, Math.PI * 2);
    ctx.fillStyle = '#F4F3EE';
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.65)';
    ctx.lineWidth = 3;
    ctx.stroke();

    tintLabel.textContent = `Tint ${Math.round(cur.s * 100)}%`;
  };

  let dragging = false;
  const applyWheelPointer = (e: PointerEvent) => {
    const r = cv.getBoundingClientRect();
    const cx = r.width / 2;
    const cy = r.height / 2;
    const R = Math.max(20, r.width / 2 - 4);
    const dx = (e.clientX - r.left - cx) / R;
    const dy = -(e.clientY - r.top - cy) / R;
    const mag = Math.hypot(dx, dy);
    const s = Math.min(1, mag);
    const h = mag > 0 ? (Math.atan2(dy, dx) * 180) / Math.PI : 0;
    ensureWheelsOn();
    const entry = w.fxState?.wheels?.[activeZone];
    if (entry) {
      entry.h = h;
      entry.s = s;
    }
    drawInteractiveWheel();
    w.wheelChanged?.();
  };

  cv.addEventListener('pointerdown', (e) => {
    dragging = true;
    try {
      cv.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    applyWheelPointer(e);
  });
  cv.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    applyWheelPointer(e);
  });
  const endWheel = () => {
    if (!dragging) return;
    dragging = false;
    w.wheelChanged?.();
  };
  cv.addEventListener('pointerup', endWheel);
  cv.addEventListener('pointercancel', endWheel);
  cv.addEventListener('dblclick', () => {
    w.wheelReset?.(activeZone);
    drawInteractiveWheel();
    lumaDial.sync();
  });

  for (const z of zones) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `oms-cat-tab${z.id === activeZone ? ' is-active' : ''}`;
    b.dataset.wheelZone = z.id;
    b.textContent = z.label;
    b.onclick = () => {
      activeZone = z.id;
      tabsRow.querySelectorAll('.oms-cat-tab').forEach((el) => el.classList.toggle('is-active', el === b));
      lumaDial.setSpec(makeLumaSpec(activeZone), 'LUMA');
      drawInteractiveWheel();
    };
    tabsRow.appendChild(b);
  }

  const footer = buildSubSheetFooter({
    title: 'WHEELS',
    onCancel: revertSubSheetSnapshot,
    onDone: commitSubSheet,
    onReset: () => {
      w.wheelResetAll?.();
      drawInteractiveWheel();
      lumaDial.sync();
    },
  });

  dock.append(tabsRow, bodyRow, footer);
  drawInteractiveWheel();
  subMode = 'wheels';
  setSubsheetOpen(true);
  w.fxSheetClose?.();
}

/**
 * Single-card Unified HSL + Point Color sub-sheet matching Screenshot 13.10.28.
 */
function renderUnifiedHslSubSheet(): void {
  captureSubSheetSnapshot();
  const dock = ensureDock();
  dock.innerHTML = '';
  dock.hidden = false;

  const w = W();
  let mode: 'band' | 'point' = 'band';
  let activeBand = w.hslBand || 'Orange';
  let activeKey = 'sat';

  const card = document.createElement('div');
  card.className = 'oms-hsl-card oms-fade-on-scrub';

  const topRow = document.createElement('div');
  topRow.className = 'oms-hsl-top';

  const specBox = document.createElement('div');
  specBox.className = 'oms-hsl-spectrum';

  const badge = document.createElement('div');
  badge.className = 'oms-hsl-readout tabular-nums';
  const badgeSwatch = document.createElement('i');
  badgeSwatch.className = 'oms-hsl-rd-swatch';
  const badgeText = document.createElement('span');
  badge.append(badgeSwatch, badgeText);
  specBox.appendChild(badge);

  const barsWrap = document.createElement('div');
  barsWrap.className = 'oms-hsl-bars';
  const histCounts = (() => {
    try {
      const c = w.hslHistCompute?.(48);
      if (Array.isArray(c) && c.length) return c;
    } catch {
      // safe fallback
    }
    return Array.from({ length: 48 }, (_, i) => 0.25 + 0.45 * Math.abs(Math.sin(i * 0.28)));
  })();
  const maxC = Math.max(...histCounts, 0.001);
  histCounts.forEach((c, i) => {
    const bar = document.createElement('span');
    const deg = ((i + 0.5) / histCounts.length) * 360;
    bar.style.height = `${Math.max(12, Math.round((c / maxC) * 100))}%`;
    bar.style.background = `hsl(${Math.round(deg)}, 68%, 55%)`;
    barsWrap.appendChild(bar);
  });
  const needle = document.createElement('span');
  needle.className = 'oms-hsl-needle';
  barsWrap.appendChild(needle);
  specBox.appendChild(barsWrap);

  const sideActions = document.createElement('div');
  sideActions.className = 'oms-hsl-side';

  const eyeBtn = document.createElement('button');
  eyeBtn.type = 'button';
  eyeBtn.className = 'oms-hsl-side-btn oms-hsl-eye';
  eyeBtn.setAttribute('aria-label', 'Pick color from photo');
  eyeBtn.title = 'Pick point color';
  eyeBtn.innerHTML = OMS_ICONS.eyedropper;
  eyeBtn.onclick = () => {
    mode = 'point';
    w.pcEyedropper?.();
    syncHslUI();
  };

  const resetSmall = document.createElement('button');
  resetSmall.type = 'button';
  resetSmall.className = 'oms-hsl-side-btn';
  resetSmall.setAttribute('aria-label', 'Reset color band');
  resetSmall.title = 'Reset current color';
  resetSmall.innerHTML = OMS_ICONS.rotateCcw;
  resetSmall.onclick = () => {
    if (mode === 'band') w.hslResetBand?.();
    else w.pcDelete?.();
    syncHslUI();
  };

  sideActions.append(eyeBtn, resetSmall);
  topRow.append(specBox, sideActions);

  const swatchesRow = document.createElement('div');
  swatchesRow.className = 'oms-hsl-swatches';
  for (const sw of HSL_SWATCHES) {
    const bt = document.createElement('button');
    bt.type = 'button';
    bt.className = 'oms-hsl-sw';
    bt.dataset.band = sw.band;
    bt.style.background = sw.hex;
    bt.setAttribute('aria-label', sw.band);
    bt.onclick = () => {
      mode = 'band';
      activeBand = sw.band;
      w.hslSetBand?.(sw.band);
      syncHslUI();
    };
    swatchesRow.appendChild(bt);
  }

  barsWrap.addEventListener('pointerdown', (e) => {
    const r = barsWrap.getBoundingClientRect();
    if (!r.width) return;
    const norm = Math.max(0, Math.min(0.999, (e.clientX - r.left) / r.width));
    const idx = Math.floor(norm * HSL_SWATCHES.length);
    const chosen = HSL_SWATCHES[idx];
    mode = 'band';
    activeBand = chosen.band;
    w.hslSetBand?.(chosen.band);
    syncHslUI();
  });

  card.append(topRow, swatchesRow);

  const hslParams: readonly OmsParamSpec[] = [
    { key: 'hue', label: 'Hue', sliderId: 'sl-hsl-h', toggleId: 'tg-hsl', fieldsId: 'ff-hsl', defaultValue: 0, onInput: (v) => { w.hslSlider?.('hue', v); syncReadout(); } },
    { key: 'sat', label: 'Sat', sliderId: 'sl-hsl-s', toggleId: 'tg-hsl', fieldsId: 'ff-hsl', defaultValue: 0, onInput: (v) => w.hslSlider?.('sat', v) },
    { key: 'lum', label: 'Lum', sliderId: 'sl-hsl-l', toggleId: 'tg-hsl', fieldsId: 'ff-hsl', defaultValue: 0, onInput: (v) => w.hslSlider?.('lum', v) },
    { key: 'range', label: 'Range', sliderId: 'sl-pc-r', toggleId: 'tg-pointcolor', fieldsId: 'ff-pointcolor', defaultValue: 35, min: 0, max: 100, onInput: (v) => w.pcSlider?.('range', v) },
  ];

  const strip = createParamStrip(hslParams, activeKey, (k) => {
    activeKey = k;
    if (k === 'range') mode = 'point';
    dial.setSpec(hslParams.find((p) => p.key === k) ?? hslParams[0]);
  });

  const dial = createVernierDial(hslParams[1], {
    compact: true,
    onValueChange: () => {
      strip.sync(activeKey);
      syncReadout();
      syncSwatches();
    },
  });
  activeStrip = strip;
  activeDial = dial;

  const syncReadout = () => {
    const sw = HSL_SWATCHES.find((s) => s.band === activeBand) ?? HSL_SWATCHES[1];
    const hShift = Math.round((w.fxState?.hsl?.hue?.[activeBand] ?? 0) * 0.45);
    const targetDeg = ((sw.deg + hShift) % 360 + 360) % 360;
    badgeSwatch.style.background = `linear-gradient(90deg, ${sw.hex} 50%, hsl(${targetDeg}, 72%, 58%) 50%)`;
    badgeText.textContent = `${sw.deg}° → ${targetDeg}°`;
    needle.style.left = `${Math.max(2, Math.min(98, (sw.deg / 360) * 100))}%`;
  };

  const syncSwatches = () => {
    const H = w.fxState?.hsl;
    swatchesRow.querySelectorAll<HTMLButtonElement>('.oms-hsl-sw').forEach((bt) => {
      const band = bt.dataset.band ?? '';
      const isMod = Boolean(H?.hue?.[band] || H?.sat?.[band] || H?.lum?.[band]);
      bt.classList.toggle('is-active', band === activeBand && mode === 'band');
      bt.classList.toggle('is-mod', isMod);
    });
  };

  const syncHslUI = () => {
    syncReadout();
    syncSwatches();
    strip.sync(activeKey);
    dial.sync();
  };

  const footer = buildSubSheetFooter({
    title: 'HSL',
    onCancel: revertSubSheetSnapshot,
    onDone: commitSubSheet,
    onReset: () => {
      w.hslResetAll?.();
      syncHslUI();
    },
  });

  dock.append(card, strip.el, dial.el, footer);
  syncHslUI();
  subMode = 'hsl';
  setSubsheetOpen(true);
  w.fxSheetClose?.();
}

/**
 * Clean Masks Sub-Sheet matching LocalPanel.tsx.
 */
function renderMasksSubSheet(): void {
  captureSubSheetSnapshot();
  const dock = ensureDock();
  dock.innerHTML = '';
  dock.hidden = false;

  const w = W();
  const ensureMasksOn = () => {
    const tg = document.getElementById('tg-local');
    if (tg && !tg.classList.contains('on')) {
      tg.classList.add('on');
      document.getElementById('ff-local')?.classList.remove('ff-off');
    }
  };
  ensureMasksOn();
  if ((w.fxState?.masks?.length ?? 0) === 0) {
    try {
      w.mskAdd?.('radial');
    } catch {
      // safe fallback
    }
  }

  let curKey = 'exp';

  const topRow = document.createElement('div');
  topRow.className = 'oms-mask-top oms-fade-on-scrub';

  const addBar = document.createElement('div');
  addBar.className = 'oms-mask-pills';

  const actions = document.createElement('div');
  actions.className = 'oms-mask-actions';

  const invBtn = document.createElement('button');
  invBtn.type = 'button';
  invBtn.className = 'oms-mask-ic-btn';
  invBtn.setAttribute('aria-label', 'Invert mask');
  invBtn.title = 'Invert mask';
  invBtn.innerHTML = OMS_ICONS.flipV;

  const eyeBtn = document.createElement('button');
  eyeBtn.type = 'button';
  eyeBtn.className = 'oms-mask-ic-btn';
  eyeBtn.setAttribute('aria-label', 'Toggle mask overlay');
  eyeBtn.title = 'Show mask overlay';
  eyeBtn.innerHTML = OMS_ICONS.eye;

  const delBtn = document.createElement('button');
  delBtn.type = 'button';
  delBtn.className = 'oms-mask-ic-btn oms-danger';
  delBtn.setAttribute('aria-label', 'Delete mask');
  delBtn.title = 'Delete mask';
  delBtn.innerHTML = OMS_ICONS.trash;

  actions.append(invBtn, eyeBtn, delBtn);
  topRow.append(addBar, actions);

  const getMask = (): MaskEntry | null => {
    const arr = w.fxState?.masks;
    if (!arr?.length) return null;
    const idx = Math.max(0, Math.min(arr.length - 1, w.mskSel ?? 0));
    return arr[idx];
  };

  const makeMaskSpec = (key: string): OmsParamSpec => {
    const m = getMask();
    if (key === 'exp') {
      return {
        key: 'exp', label: 'Exposure', sliderId: '', defaultValue: 0, min: -2, max: 2, step: 0.05,
        getValue: () => getMask()?.exp ?? 0,
        onInput: (v) => { const mk = getMask(); if (mk) { mk.exp = v; w.mskRebuild?.(); w.fxUpdate?.(); } },
        formatValue: (v) => `${v > 0 ? '+' : ''}${v.toFixed(2)}`,
      };
    }
    if (key === 'con') {
      return {
        key: 'con', label: 'Contrast', sliderId: '', defaultValue: 0, min: -100, max: 100, step: 1,
        getValue: () => Math.round((getMask()?.con ?? 0) * 100),
        onInput: (v) => { const mk = getMask(); if (mk) { mk.con = v / 100; w.mskRebuild?.(); w.fxUpdate?.(); } },
      };
    }
    if (key === 'temp') {
      return {
        key: 'temp', label: 'Temp', sliderId: '', defaultValue: 0, min: -100, max: 100, step: 1,
        spectrum: 'linear-gradient(to right, #4d8bff, #f5f5f0, #ff9f43)',
        getValue: () => Math.round((getMask()?.temp ?? 0) * 100),
        onInput: (v) => { const mk = getMask(); if (mk) { mk.temp = v / 100; w.mskRebuild?.(); w.fxUpdate?.(); } },
      };
    }
    if (key === 'sat') {
      return {
        key: 'sat', label: 'Saturation', sliderId: '', defaultValue: 0, min: -100, max: 100, step: 1,
        getValue: () => Math.round((getMask()?.sat ?? 0) * 100),
        onInput: (v) => { const mk = getMask(); if (mk) { mk.sat = v / 100; w.mskRebuild?.(); w.fxUpdate?.(); } },
      };
    }
    return {
      key: 'feather', label: 'Feather', sliderId: '', defaultValue: m ? Math.round((m.feather ?? 0.5) * 100) : 50, min: 0, max: 100, step: 1, unit: '%',
      getValue: () => Math.round((getMask()?.feather ?? 0.5) * 100),
      onInput: (v) => { const mk = getMask(); if (mk) { mk.feather = v / 100; w.mskRebuild?.(); w.fxUpdate?.(); } },
    };
  };

  const maskParams = (): OmsParamSpec[] => ['exp', 'con', 'temp', 'sat', 'feather'].map(makeMaskSpec);
  const strip = createParamStrip(maskParams(), curKey, (k) => {
    curKey = k;
    dial.setSpec(makeMaskSpec(k));
  });
  const dial = createVernierDial(makeMaskSpec(curKey), {
    compact: true,
    onValueChange: () => strip.sync(curKey),
  });
  activeStrip = strip;
  activeDial = dial;

  const syncMasksUI = () => {
    addBar.innerHTML = '';
    for (const [type, label] of [['radial', '+ Radial'], ['linear', '+ Linear'], ['brush', '+ Brush']] as const) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'oms-mask-add-btn';
      b.textContent = label;
      b.onclick = () => {
        ensureMasksOn();
        try {
          w.mskAdd?.(type);
          w.mskRebuild?.();
          w.fxUpdate?.();
        } catch {
          // ignore
        }
        syncMasksUI();
      };
      addBar.appendChild(b);
    }
    const list = w.fxState?.masks ?? [];
    list.forEach((m, idx) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      const active = idx === (w.mskSel ?? 0);
      chip.className = `oms-mask-chip${active ? ' is-active' : ''}`;
      chip.textContent = m.name || `${m.type === 'linear' ? 'Linear' : m.type === 'brush' ? 'Brush' : 'Radial'} ${idx + 1}`;
      chip.onclick = () => {
        w.mskSel = idx;
        syncMasksUI();
      };
      addBar.appendChild(chip);
    });
    const cur = getMask();
    invBtn.classList.toggle('is-active', Boolean(cur?.invert));
    const ovOn = w.mskPreviewMode !== 'off';
    eyeBtn.classList.toggle('is-active', ovOn);
    eyeBtn.innerHTML = ovOn ? OMS_ICONS.eye : OMS_ICONS.eyeOff;
    delBtn.disabled = !cur;
    strip.setParams(maskParams(), curKey);
    dial.setSpec(makeMaskSpec(curKey));
  };

  invBtn.onclick = () => {
    const m = getMask();
    if (!m) return;
    m.invert = !m.invert;
    w.mskRebuild?.();
    w.fxUpdate?.();
    syncMasksUI();
  };
  eyeBtn.onclick = () => {
    const next = w.mskPreviewMode === 'off' ? 'select' : 'off';
    w.mskSetPreviewMode?.(next);
    syncMasksUI();
  };
  delBtn.onclick = () => {
    const arr = w.fxState?.masks;
    if (!arr?.length) return;
    const idx = Math.max(0, Math.min(arr.length - 1, w.mskSel ?? 0));
    arr.splice(idx, 1);
    w.mskSel = Math.max(0, Math.min(idx, arr.length - 1));
    w.mskRebuild?.();
    w.fxUpdate?.();
    syncMasksUI();
  };

  const footer = buildSubSheetFooter({
    title: 'MASKS',
    onCancel: revertSubSheetSnapshot,
    onDone: commitSubSheet,
  });

  dock.append(topRow, strip.el, dial.el, footer);
  syncMasksUI();
  subMode = 'masks';
  setSubsheetOpen(true);
  w.fxSheetClose?.();
}

/**
 * Clean Spot Heal Sub-Sheet matching LocalPanel.tsx.
 */
function renderHealSubSheet(): void {
  captureSubSheetSnapshot();
  const w = W();
  if (subMode === 'masks') w.mskSetPreviewMode?.('off');
  const dock = ensureDock();
  dock.innerHTML = '';
  dock.hidden = false;
  activeStrip = null;

  try {
    w.fxSection?.('retouch', true);
  } catch {
    // safe fallback
  }

  const topRow = document.createElement('div');
  topRow.className = 'oms-heal-top oms-fade-on-scrub';
  const hint = document.createElement('span');
  hint.className = 'oms-heal-hint';
  const actions = document.createElement('div');
  actions.className = 'oms-heal-acts';

  const undoPin = document.createElement('button');
  undoPin.type = 'button';
  undoPin.className = 'oms-mask-add-btn';
  undoPin.textContent = 'Undo pin';
  undoPin.onclick = () => {
    const arr = w.fxState?.heal;
    if (Array.isArray(arr) && arr.length) {
      arr.pop();
      w.healOverlaySync?.();
      w.fxUpdate?.();
      syncHeal();
    }
  };
  const clearBtn = document.createElement('button');
  clearBtn.type = 'button';
  clearBtn.className = 'oms-mask-add-btn oms-danger';
  clearBtn.textContent = 'Clear';
  clearBtn.onclick = () => {
    w.healClear?.();
    syncHeal();
  };
  actions.append(undoPin, clearBtn);
  topRow.append(hint, actions);

  const dialsRow = document.createElement('div');
  dialsRow.className = 'oms-heal-dials';
  const sizeDial = createVernierDial(
    {
      key: 'heal-size',
      label: 'Size',
      sliderId: 'sl-heal-size',
      defaultValue: 4,
      min: 1,
      max: 20,
      step: 0.5,
      unit: '%',
      onInput: () => {
        w.healControlInput?.();
      },
    },
    { compact: true, insetLabel: 'SIZE' },
  );
  const featherDial = createVernierDial(
    {
      key: 'heal-feather',
      label: 'Feather',
      sliderId: 'sl-heal-feather',
      defaultValue: 50,
      min: 0,
      max: 100,
      step: 1,
      unit: '%',
      onInput: () => {
        w.healControlInput?.();
      },
    },
    { compact: true, insetLabel: 'FEATHER' },
  );
  dialsRow.append(sizeDial.el, featherDial.el);
  activeDial = sizeDial;

  const syncHeal = () => {
    const n = w.fxState?.heal?.length ?? 0;
    hint.textContent = `Tap on the photo to heal dust or spots (${n})`;
    actions.hidden = n === 0;
  };

  const footer = buildSubSheetFooter({
    title: 'SPOT HEAL',
    onCancel: revertSubSheetSnapshot,
    onDone: commitSubSheet,
  });

  dock.append(topRow, dialsRow, footer);
  syncHeal();
  subMode = 'retouch';
  setSubsheetOpen(true);
}

function renderCropSheet(): void {
  captureSubSheetSnapshot();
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

  const footer = buildSubSheetFooter({
    title: 'CROP',
    doneLabel: 'Apply',
    onCancel: () => {
      w.cropCancel?.();
      subSheetSnapshot = null;
      setTab('looks');
    },
    onDone: () => {
      w.cropApply?.();
      subSheetSnapshot = null;
      setTab('looks');
    },
    onReset: () => w.geomReset?.(),
  });

  dock.append(xform, selectsRow, footer);
  subMode = 'crop';
  setSubsheetOpen(true);
}

/**
 * Look Strength sub-sheet matching Screenshot 13.10.05 (with stockSpec badge).
 */
function openLookStrength(val: string, label: string): void {
  if (!isUnified()) return;
  captureSubSheetSnapshot();
  const dock = ensureDock();
  dock.innerHTML = '';
  dock.hidden = false;

  const dh = getDehancerLook(val);
  const w = W();

  const header = document.createElement('div');
  header.className = 'oms-strength-head oms-fade-on-scrub';
  const meta = document.createElement('div');
  meta.className = 'oms-strength-meta';
  const titleLine = document.createElement('div');
  titleLine.className = 'oms-strength-title-row';
  const nm = document.createElement('strong');
  nm.className = 'font-display';
  nm.textContent = dh ? dh.label : label;
  titleLine.appendChild(nm);
  if (dh?.stockSpec) {
    const spec = document.createElement('span');
    spec.className = 'oms-strength-spec';
    spec.textContent = dh.stockSpec;
    titleLine.appendChild(spec);
  }
  meta.appendChild(titleLine);
  const desc = document.createElement('p');
  desc.textContent = dh ? dh.description : 'Balanced photochemical film rendering';
  meta.appendChild(desc);

  const favBtn = document.createElement('button');
  favBtn.type = 'button';
  favBtn.className = `oms-squircle-fav${w.csIsFav?.(val) ? ' is-fav' : ''}`;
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
    { compact: true, insetLabel: 'STRENGTH' },
  );
  activeStrip = null;
  activeDial = dial;

  const footer = buildSubSheetFooter({
    title: 'INTENSITY',
    onCancel: revertSubSheetSnapshot,
    onDone: commitSubSheet,
  });

  dock.append(header, dial.el, footer);
  subMode = 'look-strength';
  setSubsheetOpen(true);
}

/**
 * Clean History timeline sheet opened from MoreSheet.
 */
function openOmsHistorySheet(): void {
  const w = W();
  const list = w.fxHistory ?? [];
  const curIdx = w.fxHistIdx ?? 0;

  const ov = document.createElement('div');
  ov.className = 'phone-dialog oms-modal-ov';
  ov.setAttribute('role', 'dialog');
  ov.setAttribute('aria-modal', 'true');
  ov.setAttribute('aria-label', 'Edit history');

  const rows = list
    .map((entry, idx) => {
      const active = idx === curIdx;
      const lbl = escHtml(entry.label || (idx === 0 ? 'Original' : `Edit ${idx}`));
      const t = entry.ts ? new Date(entry.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
      return `<button type="button" class="oms-more-row${active ? ' is-current' : ''}" data-hist-idx="${idx}">
        <span class="oms-more-row-l"><span class="oms-hist-dot"></span><span>${lbl}</span></span>
        <span class="oms-more-meta">${t}</span>
      </button>`;
    })
    .reverse()
    .join('');

  ov.innerHTML = `<div class="oms-modal-card">
    <div class="oms-modal-head">
      <h2 class="font-display">Edit history</h2>
      <button type="button" class="oms-icon-btn phone-close" data-close aria-label="Close history">${OMS_ICONS.x}</button>
    </div>
    <div class="phone-dialog-content oms-more-list oms-hist-list">${rows || '<p class="oms-empty-note">No edits yet.</p>'}</div>
  </div>`;

  const close = () => ov.remove();
  ov.addEventListener('click', async (e) => {
    const t = e.target as HTMLElement;
    if (t === ov || t.closest('[data-close]')) {
      close();
      return;
    }
    const row = t.closest<HTMLButtonElement>('[data-hist-idx]');
    if (row) {
      const idx = parseInt(row.dataset.histIdx || '0', 10);
      if (w._fxHistoryTransition && idx !== curIdx) {
        w.fxHistIdx = idx;
        await w._fxHistoryTransition(curIdx, idx);
        w.fxSyncTopbarDisabled?.();
      }
      close();
    }
  });
  document.body.appendChild(ov);
}

/**
 * Clean More / Options modal sheet matching MoreSheet.tsx.
 * Preserves `.phone-dialog` & `.phone-dialog-content` + "Copy settings" / "Paste settings"
 * labels so existing mobile_ux.mjs tests stay green.
 */
function openOmsMoreSheet(): void {
  document.querySelector('.oms-more-ov')?.remove();
  const w = W();
  const themeName = UI_THEMES.find((t) => t.id === getActiveTheme())?.name ?? getActiveTheme();
  const tbName = TOOLBAR_STYLES.find((t) => t.id === getActiveToolbar())?.name ?? getActiveToolbar();
  const histCount = w.fxHistory?.length ?? 0;
  const imgInfo = w.fxImages?.[0];
  const domName =
    document.querySelector('#fx-mcap b')?.textContent?.trim() ||
    document.getElementById('db-title-name')?.textContent?.trim() ||
    '';
  const fileName = escHtml(imgInfo?.name || domName || 'Photo');
  const cvEl = document.getElementById('fx-canvas') as HTMLCanvasElement | null;
  const dimsW = (w.fxImg ? (w.fxImg as HTMLImageElement).naturalWidth || w.fxImg.width : 0) || cvEl?.width || 0;
  const dimsH = (w.fxImg ? (w.fxImg as HTMLImageElement).naturalHeight || w.fxImg.height : 0) || cvEl?.height || 0;
  const activeEdits = ADJUST_GROUPS.filter((g) => isGroupModified(g.key)).length;

  const ov = document.createElement('div');
  ov.className = 'phone-dialog oms-modal-ov oms-more-ov';
  ov.setAttribute('role', 'dialog');
  ov.setAttribute('aria-modal', 'true');
  ov.setAttribute('aria-label', 'Options');

  ov.innerHTML = `<div class="oms-modal-card">
    <div class="oms-modal-head">
      <h2 class="font-display">Options</h2>
      <button type="button" class="oms-icon-btn phone-close" data-close aria-label="Close options">${OMS_ICONS.x}</button>
    </div>
    <div class="phone-dialog-content oms-more-list">
      <button type="button" class="oms-more-row" data-act="styles">
        <span class="oms-more-row-l"><span class="oms-accent-ic">${OMS_ICONS.palette}</span><span>Interface &amp; toolbar style</span></span>
        <span class="oms-more-badge">${escHtml(themeName)} · ${escHtml(tbName)}</span>
      </button>
      <button type="button" class="oms-more-row" data-act="import-lut">
        <span class="oms-more-row-l"><span class="oms-accent-ic">${OMS_ICONS.fileUp}</span><span>Import .cube / .xmp preset</span></span>
        <span class="oms-more-meta">LUT · XMP</span>
      </button>
      <button type="button" class="oms-more-row" data-act="history">
        <span class="oms-more-row-l">${OMS_ICONS.history}<span>Edit history</span></span>
        <span class="oms-more-meta">${histCount}</span>
      </button>
      <button type="button" class="oms-more-row" data-act="copy">
        <span class="oms-more-row-l">${OMS_ICONS.clipboard}<span>Copy settings</span></span>
      </button>
      <button type="button" class="oms-more-row" data-act="paste"${copiedRecipeJson ? '' : ' disabled'}>
        <span class="oms-more-row-l">${OMS_ICONS.clipboardPaste}<span>Paste settings</span></span>
      </button>
      <button type="button" class="oms-more-row oms-danger" data-act="reset">
        <span class="oms-more-row-l">${OMS_ICONS.rotateCcw}<span>Reset all edits</span></span>
      </button>
    </div>
    <div class="oms-exif-block">
      <h3>Frame details</h3>
      <div class="oms-exif-row"><span>File</span><code>${fileName}</code></div>
      <div class="oms-exif-row"><span>Dimensions</span><code>${dimsW} × ${dimsH}</code></div>
      <div class="oms-exif-row"><span>Active edits</span><code>${activeEdits}</code></div>
    </div>
  </div>`;

  const close = () => ov.remove();
  ov.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t === ov || t.closest('[data-close]')) {
      close();
      return;
    }
    const act = t.closest<HTMLButtonElement>('[data-act]')?.dataset.act;
    if (!act) return;
    close();
    if (act === 'styles') openOmsThemeModal();
    else if (act === 'import-lut') {
      const f = document.getElementById('fx-lut-file') as HTMLInputElement | null;
      f?.click();
    } else if (act === 'history') openOmsHistorySheet();
    else if (act === 'copy') {
      try {
        copiedRecipeJson = JSON.stringify(w.getUISnapshot?.());
        try {
          localStorage.setItem('cs-mlib-copied', copiedRecipeJson);
        } catch {
          // ignore
        }
        w.toast?.('Copied settings');
      } catch {
        // ignore
      }
    } else if (act === 'paste' && copiedRecipeJson) {
      try {
        w.applyUISnapshot?.(JSON.parse(copiedRecipeJson));
        w.fxUpdate?.();
        w.fxHistoryPush?.();
        w.toast?.('Pasted settings');
      } catch {
        // ignore
      }
    } else if (act === 'reset') {
      w.fxResetAll?.();
      w.fxHistoryPush?.();
      w.toast?.('Reset all edits');
    }
  });
  document.body.appendChild(ov);
}

/**
 * Clean Export Sheet matching ExportSheet.tsx, wired directly to #sel-exp-size,
 * #sel-exp-fmt, #sl-exp-q, and exportFX() so MobileExport receipts keep working.
 */
function openOmsExportSheet(): void {
  document.querySelector('.oms-export-ov')?.remove();
  const w = W();
  const sizeSel = document.getElementById('sel-exp-size') as HTMLSelectElement | null;
  const fmtSel = document.getElementById('sel-exp-fmt') as HTMLSelectElement | null;
  const qInp = document.getElementById('sl-exp-q') as HTMLInputElement | null;

  const cvEl = document.getElementById('fx-canvas') as HTMLCanvasElement | null;
  const srcW = (w.fxImg ? (w.fxImg as HTMLImageElement).naturalWidth || w.fxImg.width : 0) || cvEl?.width || 1600;
  const srcH = (w.fxImg ? (w.fxImg as HTMLImageElement).naturalHeight || w.fxImg.height : 0) || cvEl?.height || 1066;

  let curSize = sizeSel?.value || '0';
  let curFmt = (fmtSel?.value || 'jpeg').toLowerCase();
  if (curFmt === 'auto' || curFmt === 'jpg') curFmt = 'jpeg';
  let curQ = parseInt(qInp?.value || '92', 10) || 92;

  const computeDims = () => {
    const cap = parseInt(curSize, 10) || 0;
    const maxEdge = Math.max(srcW, srcH);
    const scale = cap > 0 && maxEdge > cap ? cap / maxEdge : 1;
    return { w: Math.max(1, Math.round(srcW * scale)), h: Math.max(1, Math.round(srcH * scale)) };
  };

  const formatEstimate = (dw: number, dh: number) => {
    const px = dw * dh;
    const bpp = curFmt === 'png' ? 1.4 : curFmt === 'webp' ? 0.14 + (curQ / 100) * 0.25 : 0.2 + (curQ / 100) * 0.35;
    const mb = (px * bpp) / (1024 * 1024);
    return mb >= 1 ? `${mb.toFixed(1)} MB` : `${Math.max(40, Math.round(mb * 1024))} KB`;
  };

  const ov = document.createElement('div');
  ov.className = 'phone-dialog oms-modal-ov oms-export-ov';
  ov.setAttribute('role', 'dialog');
  ov.setAttribute('aria-modal', 'true');
  ov.setAttribute('aria-label', 'Export photo');

  const d0 = computeDims();
  ov.innerHTML = `<div class="oms-modal-card">
    <div class="oms-modal-head">
      <div>
        <h2 class="font-display">Export photo</h2>
        <p class="oms-exp-sub tabular-nums" data-exp-meta>${d0.w} × ${d0.h} px · ≈ ${formatEstimate(d0.w, d0.h)}</p>
      </div>
      <button type="button" class="oms-icon-btn phone-close" data-close aria-label="Close export sheet">${OMS_ICONS.x}</button>
    </div>
    <div class="phone-dialog-content oms-exp-body">
      <div class="oms-exp-group">
        <span class="oms-exp-label">RESOLUTION</span>
        <div class="oms-exp-presets">
          <button type="button" class="oms-exp-card" data-exp-size="1600"><strong>Web</strong><span>1600px</span></button>
          <button type="button" class="oms-exp-card" data-exp-size="2048"><strong>Social</strong><span>2048px</span></button>
          <button type="button" class="oms-exp-card" data-exp-size="0"><strong>Full size</strong><span>Original</span></button>
        </div>
      </div>
      <div class="oms-exp-group">
        <span class="oms-exp-label">FORMAT</span>
        <div class="oms-exp-fmts">
          <button type="button" data-exp-fmt="jpeg">JPEG</button>
          <button type="button" data-exp-fmt="webp">WebP</button>
          <button type="button" data-exp-fmt="png">PNG</button>
        </div>
      </div>
      <div class="oms-exp-group" data-exp-q-wrap>
        <span class="oms-exp-label">QUALITY</span>
        <div data-exp-dial-host></div>
      </div>
      <button type="button" class="oms-exp-save-btn" data-exp-save>${OMS_ICONS.download}<span>Save Photo</span></button>
    </div>
  </div>`;

  const dialHost = ov.querySelector<HTMLElement>('[data-exp-dial-host]')!;
  const qDial = createVernierDial(
    {
      key: 'exp-q',
      label: 'Quality',
      sliderId: 'sl-exp-q',
      defaultValue: 92,
      min: 60,
      max: 100,
      step: 1,
      unit: '%',
      onInput: (v) => {
        curQ = Math.round(v);
        syncMeta();
      },
    },
    { compact: true, insetLabel: 'QUALITY' },
  );
  dialHost.appendChild(qDial.el);

  const syncMeta = () => {
    const d = computeDims();
    const metaEl = ov.querySelector('[data-exp-meta]');
    if (metaEl) metaEl.textContent = `${d.w} × ${d.h} px · ≈ ${formatEstimate(d.w, d.h)}`;
    ov.querySelectorAll<HTMLButtonElement>('[data-exp-size]').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.expSize === curSize);
    });
    ov.querySelectorAll<HTMLButtonElement>('[data-exp-fmt]').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.expFmt === curFmt);
    });
    const qw = ov.querySelector<HTMLElement>('[data-exp-q-wrap]');
    if (qw) qw.hidden = curFmt === 'png';
  };
  syncMeta();

  const close = () => ov.remove();
  ov.addEventListener('click', async (e) => {
    const t = e.target as HTMLElement;
    if (t === ov || t.closest('[data-close]')) {
      close();
      return;
    }
    const sz = t.closest<HTMLButtonElement>('[data-exp-size]');
    if (sz?.dataset.expSize !== undefined) {
      curSize = sz.dataset.expSize;
      if (sizeSel) {
        sizeSel.value = curSize;
        sizeSel.dispatchEvent(new Event('change', { bubbles: true }));
      }
      syncMeta();
      return;
    }
    const fm = t.closest<HTMLButtonElement>('[data-exp-fmt]');
    if (fm?.dataset.expFmt) {
      curFmt = fm.dataset.expFmt;
      if (fmtSel) {
        fmtSel.value = curFmt;
        fmtSel.dispatchEvent(new Event('change', { bubbles: true }));
      }
      syncMeta();
      return;
    }
    if (t.closest('[data-exp-save]')) {
      const saveBtn = ov.querySelector<HTMLButtonElement>('[data-exp-save]');
      if (saveBtn) {
        saveBtn.disabled = true;
        saveBtn.innerHTML = '<span>Rendering…</span>';
      }
      close();
      try {
        await w.exportFX?.();
      } catch (err) {
        w.toast?.(`Export failed: ${(err as Error)?.message || err}`);
      }
    }
  });
  document.body.appendChild(ov);
}

function openAdjustGroup(group: string): void {
  activeTab = 'adjust';
  syncNavActive();
  const w = W();
  if (group === 'light') { renderParamSubSheet('LIGHT', 'light', LIGHT_PARAMS); return; }
  if (group === 'color') { renderParamSubSheet('COLOR', 'color', COLOR_PARAMS); return; }
  if (group === 'detail') { renderParamSubSheet('DETAIL', 'detail', DETAIL_PARAMS); return; }
  if (group === 'curves') { renderCurvesSubSheet(); return; }
  if (group === 'wheels') { renderWheelsSubSheet(); return; }
  if (group === 'hsl') { renderUnifiedHslSubSheet(); return; }
  if (group === 'local') { renderMasksSubSheet(); return; }
  if (group === 'retouch') { renderHealSubSheet(); return; }
  if (dockEl) dockEl.hidden = true;
  subMode = 'external';
  setSubsheetOpen(true);
  w.fxSection?.(group);
}

function closeSubSheet(): void {
  const w = W();
  if (subMode === 'masks') w.mskSetPreviewMode?.('off');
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
    if (isUnified()) {
      w.fxSection?.('looks', true);
      if (isMobile()) document.body.classList.add('sheet-open');
    }
  }
}

function setTab(tab: OmsRootTab): void {
  const w = W();
  if (subMode === 'masks') w.mskSetPreviewMode?.('off');
  w.fxToolsClose?.();
  activeTab = tab;
  syncNavActive();

  if (tab === 'looks') {
    subMode = null;
    setSubsheetOpen(false);
    if (dockEl) dockEl.hidden = true;
    if (isUnified()) {
      w.fxSection?.('looks', true);
      if (isMobile()) document.body.classList.add('sheet-open');
      else requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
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
  nav.innerHTML = buildNavHtml('fx-nav');
  nav.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-oms-tab]');
    if (!btn?.dataset.omsTab) return;
    setTab(btn.dataset.omsTab as OmsRootTab);
  });
}

function enhanceActionAndDeskBars(): void {
  // Mobile unified header
  const actionBar = document.getElementById('fx-actionbar');
  if (actionBar && !document.getElementById('oms-header-export')) {
    actionBar.classList.add('oms-fade-on-scrub');
    const lastBtn = actionBar.lastElementChild;

    if (!document.getElementById('oms-header-compare')) {
      const cmp = document.createElement('button');
      cmp.type = 'button';
      cmp.id = 'oms-header-compare';
      cmp.className = 'fx-act oms-header-compare';
      cmp.title = 'Compare original';
      cmp.setAttribute('aria-label', 'Compare original');
      cmp.innerHTML = OMS_ICONS.compare;
      cmp.onclick = () => {
        const w = W();
        w.fxCompare = !w.fxCompare;
        w.renderPreview?.();
        cmp.classList.toggle('is-active', Boolean(w.fxCompare));
      };
      if (lastBtn) actionBar.insertBefore(cmp, lastBtn);
      else actionBar.appendChild(cmp);
    }

    if (!document.getElementById('oms-header-hist')) {
      const hb = document.createElement('button');
      hb.type = 'button';
      hb.id = 'oms-header-hist';
      hb.className = 'fx-act oms-header-hist';
      hb.title = 'Live RGB histogram';
      hb.setAttribute('aria-label', 'Toggle histogram');
      hb.innerHTML = OMS_ICONS.activity;
      hb.onclick = () => {
        const w = W();
        if (w.toggleHist) w.toggleHist();
        else w.csToggleHist?.();
        hb.classList.toggle('is-active', Boolean(w.fxHistOn));
      };
      if (lastBtn) actionBar.insertBefore(hb, lastBtn);
      else actionBar.appendChild(hb);
    }

    const expBtn = document.createElement('button');
    expBtn.type = 'button';
    expBtn.id = 'oms-header-export';
    expBtn.className = 'oms-export-pill';
    expBtn.textContent = 'Export';
    expBtn.onclick = () => openOmsExportSheet();
    actionBar.appendChild(expBtn);
  }

  // Desktop unified top bar (#fx-deskbar)
  const deskBar = document.getElementById('fx-deskbar');
  if (deskBar && !document.getElementById('oms-desk-unified-bar')) {
    deskBar.classList.add('oms-fade-on-scrub');
    const bar = document.createElement('div');
    bar.id = 'oms-desk-unified-bar';
    bar.innerHTML = `
      <button type="button" class="oms-desk-back" data-dact="gallery" aria-label="Back to gallery">${OMS_ICONS.chevLeft}<span>Gallery</span></button>
      <div class="oms-desk-center">
        <button type="button" class="oms-desk-ic" data-dact="undo" aria-label="Undo" title="Undo">${OMS_ICONS.undo}</button>
        <button type="button" class="oms-desk-ic" data-dact="redo" aria-label="Redo" title="Redo">${OMS_ICONS.redo}</button>
        <button type="button" class="oms-desk-ic" data-dact="compare" aria-label="Split compare" title="Split Compare">${OMS_ICONS.compare}</button>
        <button type="button" class="oms-desk-ic" data-dact="hist" aria-label="Live RGB histogram" title="Histogram">${OMS_ICONS.activity}</button>
        <button type="button" class="oms-desk-ic" data-dact="more" aria-label="More options" title="Options">${OMS_ICONS.more}</button>
      </div>
      <button type="button" class="oms-export-pill" data-dact="export">Export</button>`;

    bar.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-dact]');
      if (!btn) return;
      const w = W();
      switch (btn.dataset.dact) {
        case 'gallery': w.MobileLibrary?.open?.(); break;
        case 'undo': w.fxUndo?.(); break;
        case 'redo': w.fxRedo?.(); break;
        case 'compare':
          w.fxCompare = !w.fxCompare;
          w.renderPreview?.();
          btn.classList.toggle('is-active', Boolean(w.fxCompare));
          break;
        case 'hist':
          if (w.toggleHist) w.toggleHist();
          else w.csToggleHist?.();
          btn.classList.toggle('is-active', Boolean(w.fxHistOn));
          break;
        case 'more': openOmsMoreSheet(); break;
        case 'export': openOmsExportSheet(); break;
      }
    });
    deskBar.appendChild(bar);
  }
}

function patchMobileMoreMenu(): void {
  const w = W();
  const origMore = w.fxMoreMenu;
  if (!origMore || (origMore as { __omsPatched?: boolean }).__omsPatched) return;

  const wrapped = function (this: unknown, ...args: unknown[]) {
    if (isUnified()) {
      openOmsMoreSheet();
      return;
    }
    origMore.apply(this, args);
  };
  (wrapped as { __omsPatched?: boolean }).__omsPatched = true;
  w.fxMoreMenu = wrapped;
}

export function initOmsShell(): void {
  if (isLibTest()) return;
  installGlobalScrubFade();
  const boot = () => {
    document.body.classList.add('oms-unified');
    if (!/[?&]mlib=1/.test(location.search)) {
      document.body.classList.add('oms-clean-chrome');
    }
    rebuildMobileNav();
    ensureDesktopNav();
    placeDockForViewport();
    rebuildFloatingCornerPills();
    enhanceActionAndDeskBars();
    patchMobileMoreMenu();
    syncNavActive();

    // Clean mobile top bar icons matching reference (< | Undo Redo Compare Hist ••• | Export)
    const homeIc = document.querySelector('#fx-actionbar .fx-act-home .fx-act-ic');
    if (homeIc) homeIc.innerHTML = OMS_ICONS.chevLeft;
    const moreIc = document.querySelector('#fx-actionbar button[onclick*="fxMoreMenu"] .fx-act-ic');
    if (moreIc) moreIc.innerHTML = OMS_ICONS.more;

    window.addEventListener('resize', () => {
      placeDockForViewport();
      if (!isMobile() && deskNavEl) deskNavEl.hidden = false;
    });

    document.addEventListener('change', (e) => {
      const t = e.target as HTMLElement | null;
      if (t?.classList.contains('fx-slider')) {
        activeDial?.sync();
        activeStrip?.sync();
      }
    });

    const w = W();
    w.omsOpenLookStrength = openLookStrength;
    w.omsOpenMoreSheet = openOmsMoreSheet;
    w.omsOpenExportSheet = openOmsExportSheet;
    w.omsShell = {
      setTab,
      openAdjustGroup,
      closeSubSheet,
      getState: () => ({ tab: activeTab, subMode }),
    };

    let wasLibFull = document.body.classList.contains('lib-full');
    new MutationObserver(() => {
      const isLibFull = document.body.classList.contains('lib-full');
      if (wasLibFull && !isLibFull) {
        setTimeout(() => {
          if (activeTab === 'looks') w.fxSection?.('looks', true);
          window.dispatchEvent(new Event('resize'));
        }, 60);
      }
      wasLibFull = isLibFull;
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
