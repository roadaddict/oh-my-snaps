import { dismissAllOverlays, registerOverlayClose } from './close-watcher.ts';
import { ICONS } from './icons.ts';
import type { EditorTab } from '../engine/types.ts';

export type UiThemeId =
  | 'liquid-glass'
  | 'leica-crimson'
  | 'material-expressive'
  | 'swiss-mono';

export type ToolbarStyleId =
  | 'tactile-pill'
  | 'bold-flat'
  | 'swiss-type'
  | 'fuji-tactile'
  | 'liquid-capsule'
  | 'expanding-pill'
  | 'pure-minimal';

export interface UiThemeSpec {
  id: UiThemeId;
  name: string;
  subtitle: string;
  accentHex: string;
  swatches: [string, string, string];
}

export interface ToolbarStyleSpec {
  id: ToolbarStyleId;
  name: string;
  subtitle: string;
}

export const UI_THEMES: readonly UiThemeSpec[] = [
  {
    id: 'leica-crimson',
    name: 'Leica Crimson',
    subtitle: 'Smoked dark glass · Leica crimson accent · Crisp 5px radii',
    accentHex: '#E0312B',
    swatches: ['#08080A', '#F4F1EA', '#E0312B'],
  },
  {
    id: 'liquid-glass',
    name: 'Liquid Glass',
    subtitle: 'iOS 26 smoked glass · specular reflex · breathing edge glow',
    accentHex: '#7CC4FF',
    swatches: ['#050608', '#1A1E28', '#7CC4FF'],
  },
  {
    id: 'material-expressive',
    name: 'Material Expressive',
    subtitle: 'Android ink charcoal · Champagne gold · Soft squircles',
    accentHex: '#E6C78A',
    swatches: ['#0C0D11', '#1D202B', '#E6C78A'],
  },
  {
    id: 'swiss-mono',
    name: 'Swiss Monochrome',
    subtitle: 'Gallery black · Chalk white · Photo-first restraint',
    accentHex: '#FAFAFA',
    swatches: ['#050506', '#222228', '#FAFAFA'],
  },
];

export const TOOLBAR_STYLES: readonly ToolbarStyleSpec[] = [
  {
    id: 'bold-flat',
    name: 'Bold Flat',
    subtitle: 'Liquid-glass tray · frosted active tile · breathing edge glow',
  },
  {
    id: 'tactile-pill',
    name: 'Darkroom Pill',
    subtitle: 'Clean matte darkroom text pills · soft tonal active capsule',
  },
  {
    id: 'swiss-type',
    name: 'Bold Type',
    subtitle: 'Flat Swiss editorial · heavy uppercase labels · top bar',
  },
  {
    id: 'fuji-tactile',
    name: 'Fuji X-Dial',
    subtitle: 'Machined recessed bar · glowing LED · mono labels',
  },
  {
    id: 'liquid-capsule',
    name: 'Liquid Glass',
    subtitle: 'Smoked glass capsule · frosted reflex pill · breathing edge glow',
  },
  {
    id: 'expanding-pill',
    name: 'Expanding Pill',
    subtitle: 'Solid ivory active pill · bare inactive icons',
  },
  {
    id: 'pure-minimal',
    name: 'Pure Minimal',
    subtitle: 'Zero-box Leica/VSCO icons · 4px optical dot',
  },
];

const THEME_KEY = 'oms_ui_theme_v2';
const TOOLBAR_KEY = 'oms_toolbar_style_v3';

let activeTheme: UiThemeId = loadTheme();
let activeToolbar: ToolbarStyleId = loadToolbar();

function loadTheme(): UiThemeId {
  try {
    const raw = localStorage.getItem(THEME_KEY);
    if (raw === 'liquid-glass' || raw === 'leica-crimson' || raw === 'material-expressive' || raw === 'swiss-mono') {
      return raw;
    }
  } catch {
    // ignore
  }
  return 'leica-crimson';
}

function loadToolbar(): ToolbarStyleId {
  try {
    const raw = localStorage.getItem(TOOLBAR_KEY);
    if (
      raw === 'tactile-pill' ||
      raw === 'bold-flat' ||
      raw === 'swiss-type' ||
      raw === 'fuji-tactile' ||
      raw === 'liquid-capsule' ||
      raw === 'expanding-pill' ||
      raw === 'pure-minimal'
    ) {
      return raw;
    }
  } catch {
    // ignore
  }
  return 'bold-flat';
}

export function getActiveTheme(): UiThemeId {
  return activeTheme;
}

export function getActiveToolbar(): ToolbarStyleId {
  return activeToolbar;
}

export function applyTheme(id: UiThemeId): void {
  activeTheme = id;
  document.documentElement.dataset.theme = id;
  try {
    localStorage.setItem(THEME_KEY, id);
  } catch {
    // ignore
  }
}

export function applyToolbar(id: ToolbarStyleId): void {
  activeToolbar = id;
  document.documentElement.dataset.toolbar = id;
  try {
    localStorage.setItem(TOOLBAR_KEY, id);
  } catch {
    // ignore
  }
}

export function initTheme(): void {
  applyTheme(activeTheme);
  applyToolbar(activeToolbar);
}

const PREVIEW_TABS: { id: EditorTab; label: string; icon: string }[] = [
  { id: 'film', label: 'Looks', icon: ICONS.aperture },
  { id: 'effects', label: 'Film', icon: ICONS.filmRoll },
  { id: 'fix', label: 'Light', icon: ICONS.sliders },
  { id: 'colour', label: 'Colour', icon: ICONS.droplet },
  { id: 'crop', label: 'Crop', icon: ICONS.crop },
];

export function openThemeShowcaseModal(onChange?: () => void): void {
  dismissAllOverlays();
  document.querySelector('.oms-styles-ov')?.remove();
  let previewTab: EditorTab = 'film';

  const ov = document.createElement('div');
  ov.className = 'oms-modal-ov oms-styles-ov';
  ov.setAttribute('role', 'dialog');
  ov.setAttribute('aria-modal', 'true');
  ov.setAttribute('aria-label', 'Interface and toolbar styles');
  const cleanupClose = registerOverlayClose(() => ov.remove());
  const closeModal = () => {
    cleanupClose();
    ov.remove();
  };

  const render = () => {
    const tbHtml = TOOLBAR_STYLES.map((tb) => {
      const selected = tb.id === activeToolbar;
      const items = PREVIEW_TABS.map(
        (t) => `<span class="oms-pv-tab${t.id === previewTab ? ' is-on' : ''}" data-pv-tab="${t.id}">
          <span class="oms-pv-led" aria-hidden="true"></span>
          <span class="oms-pv-ic">${t.icon}</span>
          <span class="oms-pv-lbl">${t.label}</span>
          <span class="oms-pv-dot" aria-hidden="true"></span>
        </span>`,
      ).join('');
      return `<div class="oms-tb-card${selected ? ' is-sel' : ''}" data-tb="${tb.id}" role="button" tabindex="0">
        <div class="oms-tb-head">
          <div>
            <div class="oms-tb-title">${tb.name}</div>
            <div class="oms-tb-sub">${tb.subtitle}</div>
          </div>
          ${selected ? `<span class="oms-active-pill">${ICONS.check} Active</span>` : ''}
        </div>
        <div class="oms-pv-bar" data-pv-style="${tb.id}">${items}</div>
      </div>`;
    }).join('');

    const thHtml = UI_THEMES.map((th) => {
      const selected = th.id === activeTheme;
      const chips = th.swatches.map((hex) => `<i style="background:${hex}"></i>`).join('');
      return `<button type="button" class="oms-theme-card${selected ? ' is-sel' : ''}" data-th="${th.id}">
        <div class="oms-theme-preview" style="background:radial-gradient(circle at 60% 35%, color-mix(in srgb, ${th.accentHex} 24%, transparent), #06070a 72%);">
          <div class="oms-tp-top"><span class="oms-tp-l"></span><span class="oms-tp-r"></span></div>
          <div class="oms-tp-bot"><span class="oms-tp-bar" style="background:${th.accentHex}"></span><span></span><span></span><span></span></div>
          ${selected ? `<span class="oms-active-pill oms-theme-active">${ICONS.check} Active</span>` : ''}
        </div>
        <div class="oms-theme-meta">
          <span class="oms-theme-name">${th.name}</span>
          <span class="oms-theme-chips">${chips}</span>
        </div>
        <div class="oms-theme-sub">${th.subtitle}</div>
      </button>`;
    }).join('');

    ov.innerHTML = `<div class="oms-modal-card oms-styles-card">
      <div class="oms-modal-head">
        <div>
          <h2 class="font-display">Interface &amp; Toolbar Styles</h2>
          <p class="oms-modal-sub">Pick your toolbar button style and color theme — changes apply live across the editor.</p>
        </div>
        <button type="button" class="oms-icon-circle" data-close aria-label="Close styles">${ICONS.x}</button>
      </div>
      <div class="oms-styles-body">
        <div class="oms-sec-row">
          <span class="oms-sec-label">TOOLBAR BUTTON STYLE</span>
          <span class="oms-sec-hint">Tap any bar to apply · tap icons inside to test</span>
        </div>
        <div class="oms-tb-grid">${tbHtml}</div>
        <div class="oms-sec-row" style="margin-top:18px">
          <span class="oms-sec-label">INTERFACE THEME</span>
        </div>
        <div class="oms-theme-grid">${thHtml}</div>
      </div>
    </div>`;
  };

  render();
  ov.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t === ov || t.closest('[data-close]')) {
      closeModal();
      return;
    }
    const pvTab = t.closest<HTMLElement>('[data-pv-tab]');
    const tbCard = t.closest<HTMLElement>('[data-tb]');
    if (pvTab && tbCard) {
      previewTab = pvTab.dataset.pvTab as EditorTab;
      applyToolbar(tbCard.dataset.tb as ToolbarStyleId);
      onChange?.();
      render();
      return;
    }
    if (tbCard) {
      applyToolbar(tbCard.dataset.tb as ToolbarStyleId);
      onChange?.();
      render();
      return;
    }
    const thCard = t.closest<HTMLButtonElement>('[data-th]');
    if (thCard) {
      applyTheme(thCard.dataset.th as UiThemeId);
      onChange?.();
      render();
    }
  });

  document.body.appendChild(ov);
}
