/**
 * Oh My Snaps live darkroom theme & toolbar style registry.
 *
 * Pure CSS custom properties on `document.documentElement.dataset.theme` and
 * `dataset.toolbar` — zero WebGL2 rendering overhead and zero edits to the
 * frozen `src/styles/tokens.css` contract.
 *
 * Includes all 4 flagship darkroom themes and all 6 interactive toolbar styles
 * from the scaffolding repository.
 */

export type OmsThemeId = 'liquid-glass' | 'leica-crimson' | 'material-expressive' | 'swiss-mono';
export type OmsToolbarStyleId =
  | 'bold-flat'
  | 'swiss-type'
  | 'fuji-tactile'
  | 'liquid-capsule'
  | 'expanding-pill'
  | 'pure-minimal';

export interface OmsThemeSpec {
  readonly id: OmsThemeId;
  readonly name: string;
  readonly subtitle: string;
  readonly accent: string;
  readonly accentFg: string;
  readonly bg: string;
  readonly surface: string;
  readonly swatches: readonly [string, string, string];
  readonly blurPx: number;
  readonly radiusPx: number;
}

export interface OmsToolbarStyleSpec {
  readonly id: OmsToolbarStyleId;
  readonly name: string;
  readonly subtitle: string;
}

export const THEME_STORAGE_KEY = 'oms_ui_theme_v1';
export const TOOLBAR_STORAGE_KEY = 'oms_toolbar_style_v1';

export const UI_THEMES: readonly OmsThemeSpec[] = [
  {
    id: 'liquid-glass',
    name: 'Liquid Glass',
    subtitle: 'Smoked translucent glass · specular rims',
    accent: '#7CC4FF',
    accentFg: '#04101B',
    bg: '#030406',
    surface: 'rgba(16, 19, 25, 0.72)',
    swatches: ['#030406', '#161B24', '#7CC4FF'],
    blurPx: 28,
    radiusPx: 10,
  },
  {
    id: 'leica-crimson',
    name: 'Leica Crimson',
    subtitle: 'Anodized matte darkroom · crisp 5px radii',
    accent: '#E0312B',
    accentFg: '#FFFFFF',
    bg: '#08080A',
    surface: 'rgba(16, 16, 19, 0.96)',
    swatches: ['#08080A', '#1A1A1F', '#E0312B'],
    blurPx: 0,
    radiusPx: 5,
  },
  {
    id: 'material-expressive',
    name: 'Material Expressive',
    subtitle: 'Charcoal ink · warm champagne gold',
    accent: '#E6C78A',
    accentFg: '#14110A',
    bg: '#0C0D11',
    surface: 'rgba(21, 22, 28, 0.84)',
    swatches: ['#0C0D11', '#1D202B', '#E6C78A'],
    blurPx: 18,
    radiusPx: 13,
  },
  {
    id: 'swiss-mono',
    name: 'Swiss Mono',
    subtitle: 'Gallery obsidian · chalk white restraint',
    accent: '#FAFAFA',
    accentFg: '#050506',
    bg: '#050506',
    surface: 'rgba(13, 13, 15, 0.82)',
    swatches: ['#050506', '#222228', '#FAFAFA'],
    blurPx: 20,
    radiusPx: 6,
  },
];

export const TOOLBAR_STYLES: readonly OmsToolbarStyleSpec[] = [
  {
    id: 'bold-flat',
    name: 'Bold Flat',
    subtitle: 'Matte black tray · solid accent block · heavy type',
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
    subtitle: 'Smoked floating capsule · specular glass active pill',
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

/**
 * Clean minimal inline SVG icon set matching lucide-react strokes from src.zip.
 * Note: `filmRoll` is an authentic 35mm film canister (NOT a movie strip/clapper).
 */
export const OMS_ICONS = {
  aperture:
    '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="M14.31 8l5.74 9.94M9.69 8h11.48M7.38 12l5.74-9.94M9.69 16L3.95 6.06M14.31 16H2.83M16.62 12l-5.74 9.94"/></svg>',
  sliders:
    '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="4" y1="7" x2="11" y2="7"/><line x1="15" y1="7" x2="20" y2="7"/><circle cx="13" cy="7" r="2"/><line x1="4" y1="17" x2="7" y2="17"/><line x1="11" y1="17" x2="20" y2="17"/><circle cx="9" cy="17" r="2"/></svg>',
  filmRoll:
    '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 6.25V4a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v2.25"/><rect x="3.75" y="6.25" width="10.5" height="14.5" rx="2"/><path d="M8.5 10.75v5.5"/><path d="M14.25 9.5h5.25a.75.75 0 0 1 .75.75v3.1a1 1 0 0 1-.3.72l-2.05 2a1 1 0 0 1-.7.28h-2.95"/></svg>',
  crop:
    '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 2v14a2 2 0 0 0 2 2h14"/><path d="M18 22V8a2 2 0 0 0-2-2H2"/></svg>',
  heart:
    '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20.4s-7.4-4.7-9.2-9C1.2 7.6 3.5 4 7.2 4c2 0 3.7 1.1 4.8 2.8C13.1 5.1 14.8 4 16.8 4c3.7 0 6 3.6 4.4 7.4-1.8 4.3-9.2 9-9.2 9z"/></svg>',
  palette:
    '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="13.5" cy="6.5" r="1" fill="currentColor" stroke="none"/><circle cx="17.5" cy="10.5" r="1" fill="currentColor" stroke="none"/><circle cx="8.5" cy="7.5" r="1" fill="currentColor" stroke="none"/><circle cx="6.5" cy="12.5" r="1" fill="currentColor" stroke="none"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.93 0 1.65-.75 1.65-1.69 0-.44-.18-.84-.44-1.13-.29-.29-.44-.65-.44-1.12a1.64 1.64 0 0 1 1.67-1.67h2c3.05 0 5.55-2.5 5.55-5.55C21.97 6.01 17.46 2 12 2z"/></svg>',
  undo:
    '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg>',
  redo:
    '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 14l5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/></svg>',
  compare:
    '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><line x1="12" y1="2" x2="12" y2="22"/><path d="M12 7h9v10h-9z" fill="currentColor" fill-opacity="0.24" stroke="none"/></svg>',
  activity:
    '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 12h-4l-3 9L9 3l-3 9H2"/></svg>',
  more:
    '<svg viewBox="0 0 24 24" width="17" height="17" fill="currentColor" aria-hidden="true"><circle cx="5.5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="18.5" cy="12" r="1.7"/></svg>',
  eyedropper:
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 22l1-1h3l9-9"/><path d="M3 21v-3l9-9"/><path d="M15 6l3.4-3.4a2.1 2.1 0 1 1 3 3L18 9l.4.4a2.1 2.1 0 1 1-3 3l-3.8-3.8a2.1 2.1 0 1 1 3-3l.4.4z"/></svg>',
  rotateCw:
    '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/></svg>',
  rotateCcw:
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>',
  flipH:
    '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="12" y1="3" x2="12" y2="21" stroke-dasharray="2 2.5"/><path d="M3 17l5-10v10H3z"/><path d="M21 17l-5-10v10h5z" fill="currentColor" fill-opacity="0.22"/></svg>',
  flipV:
    '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="3" y1="12" x2="21" y2="12" stroke-dasharray="2 2.5"/><path d="M7 3l10 5H7V3z"/><path d="M7 21l10-5H7v5z" fill="currentColor" fill-opacity="0.22"/></svg>',
  plus:
    '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  check:
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6L9 17l-5-5"/></svg>',
  x:
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12"/></svg>',
  trash:
    '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>',
  eye:
    '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>',
  eyeOff:
    '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><line x1="2" y1="2" x2="22" y2="22"/></svg>',
  fileUp:
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M12 12v6"/><path d="m15 15-3-3-3 3"/></svg>',
  bookmarkPlus:
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/><line x1="12" y1="7" x2="12" y2="13"/><line x1="9" y1="10" x2="15" y2="10"/></svg>',
  download:
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>',
  history:
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/></svg>',
  clipboard:
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="8" height="4" x="8" y="2" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/></svg>',
  clipboardPaste:
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 2H9a1 1 0 0 0-1 1v2a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1V3a1 1 0 0 0-1-1Z"/><path d="M8 4H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2M16 4h2a2 2 0 0 1 2 2v2"/><path d="M11 14h10"/><path d="m17 10 4 4-4 4"/></svg>',
  sun:
    '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>',
  curve:
    '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><path d="M3 20C9 20 8 4 21 4"/><line x1="3" y1="20" x2="21" y2="4" stroke-opacity="0.3" stroke-dasharray="2 2.5"/></svg>',
  droplet:
    '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z"/></svg>',
  hsl:
    '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><circle cx="9.5" cy="9.5" r="4.8"/><circle cx="14.5" cy="14.5" r="4.8"/></svg>',
  wheels:
    '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.9" aria-hidden="true"><circle cx="12" cy="8" r="4"/><circle cx="8" cy="15.5" r="4"/><circle cx="16" cy="15.5" r="4"/></svg>',
  detail:
    '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l8.5 17h-17L12 3z"/></svg>',
  mask:
    '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.9" aria-hidden="true"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3.5" fill="currentColor" fill-opacity="0.3"/></svg>',
  heal:
    '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.7 6.3a3.5 3.5 0 0 1 5 5L11.3 19.7a3.5 3.5 0 0 1-5-5l8.4-8.4z"/><path d="M10.5 10.5l3 3"/></svg>',
  chevLeft:
    '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>',
  swapOrient:
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="8" width="12" height="8" rx="1.5"/><path d="M15 4h3a3 3 0 0 1 3 3v3"/><path d="M19 6l2-2-2-2" transform="translate(0 6)"/></svg>',
} as const;

let currentTheme: OmsThemeId = 'liquid-glass';
let currentToolbar: OmsToolbarStyleId = 'bold-flat';
let themeModalEl: HTMLElement | null = null;
let previewTab: 'looks' | 'adjust' | 'film' | 'crop' = 'looks';

function readStored<T extends string>(key: string, valid: readonly T[], fallback: T): T {
  try {
    const val = localStorage.getItem(key) as T | null;
    if (val && valid.includes(val)) return val;
  } catch {
    // ignore storage failures
  }
  return fallback;
}

export function getActiveTheme(): OmsThemeId {
  return currentTheme;
}

export function getActiveToolbar(): OmsToolbarStyleId {
  return currentToolbar;
}

function syncGallerySurface(): void {
  const mlib = document.getElementById('mlib');
  if (!mlib) return;
  if (document.body.classList.contains('light')) return;
  const spec = UI_THEMES.find((t) => t.id === currentTheme);
  if (!spec) return;
  mlib.style.setProperty('--mbg', spec.bg);
  mlib.style.setProperty('--mink', '#f3f1eb');
  mlib.style.setProperty('--mcell', spec.surface);
}

export function setOmsTheme(id: OmsThemeId, persist = true): void {
  const spec = UI_THEMES.find((t) => t.id === id) ?? UI_THEMES[0];
  currentTheme = spec.id;
  document.documentElement.dataset.theme = spec.id;
  syncGallerySurface();
  if (persist) {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, spec.id);
    } catch {
      // ignore storage failures
    }
  }
  themeModalEl?.querySelectorAll<HTMLElement>('[data-oms-theme]').forEach((btn) => {
    const on = btn.dataset.omsTheme === spec.id;
    btn.classList.toggle('is-active', on);
    btn.setAttribute('aria-pressed', String(on));
  });
}

export function setOmsToolbar(id: OmsToolbarStyleId, persist = true): void {
  const spec = TOOLBAR_STYLES.find((t) => t.id === id) ?? TOOLBAR_STYLES[0];
  currentToolbar = spec.id;
  document.documentElement.dataset.toolbar = spec.id;
  if (persist) {
    try {
      localStorage.setItem(TOOLBAR_STORAGE_KEY, spec.id);
    } catch {
      // ignore storage failures
    }
  }
  themeModalEl?.querySelectorAll<HTMLElement>('[data-oms-toolbar]').forEach((btn) => {
    const on = btn.dataset.omsToolbar === spec.id;
    btn.classList.toggle('is-active', on);
    btn.setAttribute('aria-pressed', String(on));
  });
}

export function closeOmsThemeModal(): void {
  if (!themeModalEl) return;
  themeModalEl.remove();
  themeModalEl = null;
}

export function openOmsThemeModal(): void {
  if (themeModalEl) {
    closeOmsThemeModal();
    return;
  }
  const ov = document.createElement('div');
  ov.className = 'oms-theme-modal-ov';
  ov.setAttribute('role', 'dialog');
  ov.setAttribute('aria-modal', 'true');
  ov.setAttribute('aria-label', 'Interface and toolbar styles');

  const renderToolbarPreview = (id: OmsToolbarStyleId): string => {
    const items: readonly [typeof previewTab, string, string][] = [
      ['looks', 'Looks', OMS_ICONS.aperture],
      ['adjust', 'Adjust', OMS_ICONS.sliders],
      ['film', 'Film', OMS_ICONS.filmRoll],
      ['crop', 'Crop', OMS_ICONS.crop],
    ];
    return `<span class="oms-tb-preview" data-preview-toolbar="${id}">${items
      .map(
        ([tabId, label, svg]) =>
          `<button type="button" class="oms-tb-p-item${tabId === previewTab ? ' is-on' : ''}" data-preview-tab="${tabId}" data-preview-owner="${id}" aria-label="${label} preview"><span class="oms-tb-p-ic">${svg}</span><em>${label}</em><i class="oms-tb-p-dot" aria-hidden="true"></i></button>`,
      )
      .join('')}</span>`;
  };

  const toolbarCards = TOOLBAR_STYLES.map((tb) => {
    const active = tb.id === currentToolbar;
    return `<div role="button" tabindex="0" class="oms-tb-card${active ? ' is-active' : ''}" data-oms-toolbar="${tb.id}" aria-pressed="${active}">
      <div class="oms-tb-card-head">
        <span class="oms-theme-meta">
          <strong>${tb.name}</strong>
          <small>${tb.subtitle}</small>
        </span>
        <span class="oms-active-badge">${OMS_ICONS.check}<span>Active</span></span>
      </div>
      ${renderToolbarPreview(tb.id)}
    </div>`;
  }).join('');

  const themeCards = UI_THEMES.map((t) => {
    const active = t.id === currentTheme;
    const chipHtml = t.swatches
      .map((hex) => `<i class="oms-theme-chip" style="background:${hex}"></i>`)
      .join('');
    return `<button type="button" class="oms-theme-card${active ? ' is-active' : ''}" data-oms-theme="${t.id}" aria-pressed="${active}">
      <span class="oms-theme-swatch" style="background:${t.bg};border-radius:${Math.min(t.radiusPx, 10)}px">
        <span class="oms-theme-swatch-bar" style="background:${t.surface};border-bottom:1px solid rgba(255,255,255,0.08)">
          <i style="background:rgba(255,255,255,0.22)"></i>
          <i style="background:#F7F5F0"></i>
        </span>
        <span class="oms-theme-swatch-stage" style="background:radial-gradient(circle at 60% 42%, ${t.accent}28, transparent 62%)"></span>
        <span class="oms-theme-swatch-dock" style="background:${t.surface};border-radius:${Math.min(t.radiusPx, 9)}px">
          <i style="background:${t.accent}"></i>
          <i></i><i></i><i></i>
        </span>
      </span>
      <span class="oms-theme-meta-row">
        <span class="oms-theme-meta">
          <strong>${t.name}</strong>
          <small>${t.subtitle}</small>
        </span>
        <span class="oms-theme-chips">${chipHtml}</span>
      </span>
      <span class="oms-active-dot" aria-hidden="true"></span>
    </button>`;
  }).join('');

  ov.innerHTML = `<div class="oms-theme-sheet">
    <div class="oms-theme-head">
      <div>
        <h2 class="font-display">Interface &amp; Toolbar Styles</h2>
        <p>Pick your toolbar button style and color theme — changes apply live across the editor.</p>
      </div>
      <button type="button" class="oms-icon-btn" data-oms-close aria-label="Close styles showcase">${OMS_ICONS.x}</button>
    </div>
    <div class="oms-theme-body">
      <section class="oms-theme-section">
        <div class="oms-theme-sec-head">
          <h3>Toolbar Button Style</h3>
          <span>Tap any bar to apply · tap icons inside to test</span>
        </div>
        <div class="oms-tb-grid">${toolbarCards}</div>
      </section>
      <section class="oms-theme-section">
        <div class="oms-theme-sec-head">
          <h3>Interface Theme</h3>
        </div>
        <div class="oms-theme-grid">${themeCards}</div>
      </section>
    </div>
  </div>`;

  const syncPreviewTab = (next: typeof previewTab) => {
    previewTab = next;
    ov.querySelectorAll<HTMLElement>('[data-preview-tab]').forEach((el) => {
      el.classList.toggle('is-on', el.dataset.previewTab === next);
    });
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      closeOmsThemeModal();
      document.removeEventListener('keydown', onKey);
    }
  };
  document.addEventListener('keydown', onKey);

  ov.addEventListener('click', (e) => {
    const target = e.target as HTMLElement;
    if (target === ov || target.closest('[data-oms-close]')) {
      document.removeEventListener('keydown', onKey);
      closeOmsThemeModal();
      return;
    }
    const pBtn = target.closest<HTMLButtonElement>('[data-preview-tab]');
    if (pBtn?.dataset.previewTab) {
      e.stopPropagation();
      syncPreviewTab(pBtn.dataset.previewTab as typeof previewTab);
      if (pBtn.dataset.previewOwner) {
        setOmsToolbar(pBtn.dataset.previewOwner as OmsToolbarStyleId);
      }
      return;
    }
    const themeBtn = target.closest<HTMLElement>('[data-oms-theme]');
    if (themeBtn?.dataset.omsTheme) {
      setOmsTheme(themeBtn.dataset.omsTheme as OmsThemeId);
      return;
    }
    const tbBtn = target.closest<HTMLElement>('[data-oms-toolbar]');
    if (tbBtn?.dataset.omsToolbar) {
      setOmsToolbar(tbBtn.dataset.omsToolbar as OmsToolbarStyleId);
    }
  });

  ov.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const tbBtn = (e.target as HTMLElement).closest<HTMLElement>('[data-oms-toolbar]');
    if (tbBtn?.dataset.omsToolbar && (e.target === tbBtn)) {
      e.preventDefault();
      setOmsToolbar(tbBtn.dataset.omsToolbar as OmsToolbarStyleId);
    }
  });

  document.body.appendChild(ov);
  themeModalEl = ov;
}

export function initOmsTheme(): void {
  const storedTheme = readStored<OmsThemeId>(
    THEME_STORAGE_KEY,
    UI_THEMES.map((t) => t.id),
    'liquid-glass',
  );
  const storedToolbar = readStored<OmsToolbarStyleId>(
    TOOLBAR_STORAGE_KEY,
    TOOLBAR_STYLES.map((t) => t.id),
    'bold-flat',
  );
  setOmsTheme(storedTheme, false);
  setOmsToolbar(storedToolbar, false);

  const w = window as unknown as {
    omsOpenThemeModal?: () => void;
    omsSetTheme?: (id: OmsThemeId) => void;
    omsSetToolbar?: (id: OmsToolbarStyleId) => void;
    omsIcons?: typeof OMS_ICONS;
    omsThemeInfo?: () => { theme: string; toolbar: string };
  };
  w.omsOpenThemeModal = openOmsThemeModal;
  w.omsSetTheme = (id) => setOmsTheme(id);
  w.omsSetToolbar = (id) => setOmsToolbar(id);
  w.omsIcons = OMS_ICONS;
  w.omsThemeInfo = () => ({
    theme: UI_THEMES.find((t) => t.id === currentTheme)?.name ?? currentTheme,
    toolbar: TOOLBAR_STYLES.find((t) => t.id === currentToolbar)?.name ?? currentToolbar,
  });
}
