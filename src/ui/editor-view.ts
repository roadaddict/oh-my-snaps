import { decodeBlobToDisplay, downscaleToWorkingCanvas } from '../engine/decoder.ts';
import {
  HSL_CHANNELS,
  applyLookSelection,
  cloneEditState,
  cloneHistory,
  createDefaultColorCopy,
  createDefaultEditState,
  createDefaultHsl,
  createDefaultPointColor,
  createDefaultWheels,
  createHistory,
  getOrientedDimensions,
  getPresentState,
  hueToNearestChannel,
  hydrateHistory,
  isCropModified,
  isHslModified,
  jumpHistory,
  pushHistory,
  redoHistory,
  undoHistory,
  type HistoryState,
} from '../engine/edit-math.ts';
import { GpuEditEngine } from '../engine/gpu-pipeline.ts';
import { getPhotoOriginalBlob } from '../engine/library-store.ts';
import { getLookById } from '../engine/looks-catalog.ts';
import { parseCubeLut, parseXmpPreset, lut33ToBytes } from '../engine/lut-store.ts';
import type { EditorTab, EditState, FilmLook, HslChannelId, MaskLayer, PhotoRecord } from '../engine/types.ts';
import type { EditorSubRoute } from '../ts/app-history.ts';
import { shareOrDownloadPhoto, triggerBlobDownload } from '../ts/export/share-photo.ts';
import { dismissTopOverlay, registerOverlayClose } from './close-watcher.ts';
import { hapticTap } from './haptics.ts';
import { ICONS } from './icons.ts';
import { openExportSheet, type ExportOptions } from './modals/export-sheet.ts';
import { openHistorySheet } from './modals/history-sheet.ts';
import { openMoreSheet } from './modals/more-sheet.ts';
import {
  createColourPanel,
  formatColourSampleLabel,
  isColourModified,
  type ColourPanelHandle,
  type ColourParamKey,
  type ColourTab,
} from './panels/colour-panel.ts';
import { createCropPanel, type CropPanelHandle } from './panels/crop-panel.ts';
import { createEffectsPanel, isEffectsModified, type EffectsPanelHandle } from './panels/effects-panel.ts';
import {
  createCircularRadialMask,
  createFixPanel,
  formatSpotPillLabel,
  isFixModified,
  type FixGroupId,
  type FixPanelHandle,
  type FixPanelState,
} from './panels/fix-panel.ts';
import type { HealPanelState } from './panels/heal-panel.ts';
import { createLooksPanel, type LooksPanelHandle } from './panels/looks-panel.ts';
import { createPhotoCanvas, type ColorSampleMarker } from './photo-canvas.ts';
import { DESKTOP_PAD_MEDIA_QUERY, shouldDockDesktopPad } from './tactile-pad.ts';
import { openThemeShowcaseModal } from './themes.ts';
import { createToolbarNav } from './toolbar-nav.ts';

export interface EditorCallbacks {
  photo: PhotoRecord;
  getLibrary: () => PhotoRecord[];
  getUserLooks: () => FilmLook[];
  getFavouriteLookIds: () => string[];
  hasCopiedEdits: () => boolean;
  initialTab?: EditorTab;
  initialSub?: EditorSubRoute;
  onRouteChange?: (tab: EditorTab, sub?: EditorSubRoute, opts?: { preferBack?: boolean }) => void;
  onBack: () => void;
  onSaveEdits: (photoId: string, edits: EditState, history: HistoryState) => Promise<void>;
  onToggleFavouritePhoto: (photoId: string) => Promise<void>;
  onToggleFavouriteLook: (lookId: string) => void;
  onSaveUserLook: (look: FilmLook) => void;
  onDeleteUserLook: (lookId: string) => void;
  onCopyEdits: (edits: EditState) => void;
  onPasteEdits: () => EditState | null;
  onMarkExported: (photoId: string) => Promise<void>;
  onExportBackup: () => Promise<void>;
  onRestoreBackup: (file: File) => Promise<void>;
  onNotify: (msg: string) => void;
}

const DESKTOP_LOOKS_COLLAPSED_KEY = 'oms.desktopLooksCollapsed';

function readDesktopLooksCollapsed(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(DESKTOP_LOOKS_COLLAPSED_KEY) === '1';
  } catch {
    return false;
  }
}

function writeDesktopLooksCollapsed(collapsed: boolean): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(DESKTOP_LOOKS_COLLAPSED_KEY, collapsed ? '1' : '0');
    }
  } catch {
    // ignore storage errors
  }
}

export interface EditorViewHandle {
  dispose: () => void;
  getPhotoId: () => string;
  applyRoute: (tab: EditorTab, sub?: EditorSubRoute) => void;
  flushEdits: () => Promise<void>;
}

export function mountEditorView(
  container: HTMLElement,
  cb: EditorCallbacks,
): EditorViewHandle {
  const photo = cb.photo;
  let history: HistoryState = hydrateHistory(photo.history, photo.edits, photo.width, photo.height);
  let workingEdits: EditState = cloneEditState(getPresentState(history));

  const desktopMq = typeof window !== 'undefined' ? window.matchMedia('(min-width: 1024px)') : null;
  let isDesktop = desktopMq?.matches ?? false;
  const tallDesktopMq = typeof window !== 'undefined' ? window.matchMedia(DESKTOP_PAD_MEDIA_QUERY) : null;
  let isTallDesktop = tallDesktopMq?.matches ?? false;
  let desktopPadDocked = true;
  let desktopLooksCollapsed = readDesktopLooksCollapsed();
  const initialTabCandidate: EditorTab = cb.initialTab ?? (isDesktop ? 'fix' : 'film');
  let activeTab: EditorTab = isDesktop && initialTabCandidate === 'film' ? 'fix' : initialTabCandidate;

  let splitCompare = false;
  let showHistogram = false;
  let padModes = { effects: false, fix: false, colour: false };
  const initialSub = cb.initialSub;
  const initColourTab: ColourTab =
    activeTab === 'colour' && (initialSub === 'hsl' || initialSub === 'wheels' || initialSub === 'match')
      ? initialSub
      : 'basic';
  let colourActiveTab: ColourTab = initColourTab;
  let pendingColourTab: ColourTab | null = initColourTab !== 'basic' ? initColourTab : null;
  let pendingFixGroup: FixGroupId | null = null;
  const initFixExpanded = activeTab === 'fix' && (initialSub === 'curves' || initialSub === 'heal');
  const initFixSpot = activeTab === 'fix' && initialSub === 'spot' && workingEdits.masks.length > 0;
  let fixState: FixPanelState = {
    mode: initFixSpot ? 'spot' : 'whole',
    expanded: initFixExpanded,
    padMode: false,
    wholeProTab: initialSub === 'heal' ? 'heal' : 'curves',
    selectedMaskId: workingEdits.masks[0]?.id ?? null,
    showMaskOverlay: false,
    activeParamKey: 'light',
    autoAppliedSnapshot: null,
  };
  let healState: HealPanelState = { brushSize: 30, feather: 55 };
  let colourActiveBand: HslChannelId = 'orange';
  let colourActiveParam: ColourParamKey = 'sat';
  let colorMarkerPos: { x: number; y: number; hex: string } | null = null;

  const getCurrentSub = (): EditorSubRoute | undefined => {
    if (activeTab === 'fix') {
      if (fixState.expanded) return fixState.wholeProTab === 'heal' ? 'heal' : 'curves';
      if (fixState.mode === 'spot') return 'spot';
      return undefined;
    }
    if (activeTab === 'colour') {
      return colourActiveTab === 'basic' ? undefined : colourActiveTab;
    }
    return undefined;
  };

  let fullSource: HTMLCanvasElement | ImageBitmap | null = null;
  let workSource: HTMLCanvasElement | null = null;

  let mobileLooksHandle: LooksPanelHandle | null = null;
  let desktopLooksHandle: LooksPanelHandle | null = null;
  let effectsHandle: EffectsPanelHandle | null = null;
  let fixHandle: FixPanelHandle | null = null;
  let colourHandle: ColourPanelHandle | null = null;
  let cropHandle: CropPanelHandle | null = null;
  let saveTimer = 0;

  const engine = new GpuEditEngine();

  const root = document.createElement('div');
  root.className = 'oms-editor';

  // Unified Minimal Modeless Top Bar — IDENTICAL across all 5 tabs!
  const topBar = document.createElement('div');
  topBar.className = 'oms-topbar oms-fade-on-scrub';
  topBar.innerHTML = `
    <div class="oms-topbar-l">
      <button type="button" class="oms-back-btn" data-tb="back" aria-label="Back to Gallery">${ICONS.back}</button>
    </div>
    <div class="oms-topbar-r">
      <button type="button" class="oms-top-ic" data-tb="undo" aria-label="Undo">${ICONS.undo}</button>
      <button type="button" class="oms-top-ic" data-tb="redo" aria-label="Redo">${ICONS.redo}</button>
      <button type="button" class="oms-top-ic" data-tb="split" aria-label="Split compare">${ICONS.split}</button>
      <button type="button" class="oms-top-ic" data-tb="more" aria-label="More options">${ICONS.more}</button>
      <div class="oms-share-split">
        <button type="button" class="oms-export-pill oms-share-main" data-tb="export">Share</button>
        <span class="oms-share-sep" aria-hidden="true"></span>
        <button type="button" class="oms-export-pill oms-share-caret" data-tb="export-menu" aria-label="Export options menu" aria-haspopup="menu" aria-expanded="false">${ICONS.chevronDown}</button>
      </div>
    </div>`;

  const workspace = document.createElement('div');
  workspace.className = 'oms-workspace';

  const stageCol = document.createElement('div');
  stageCol.className = 'oms-stage-col';

  const getOrientedDims = () => {
    const srcW = workSource?.width || photo.width || 1200;
    const srcH = workSource?.height || photo.height || 800;
    return getOrientedDimensions(srcW, srcH, workingEdits.crop.rotation);
  };

  const photoCanvas = createPhotoCanvas(engine, {
    getEdits: () => workingEdits,
    getUserLooks: cb.getUserLooks,
    onCropRectChange: (rect) => {
      workingEdits = { ...workingEdits, crop: { ...workingEdits.crop, rect } };
      cropHandle?.syncValues();
      renderStage(false);
    },
    onCropCommit: () => {
      commitEdits('Crop', workingEdits);
      cropHandle?.syncValues();
    },
    onUpdateMask: (id, patch, commit) => {
      workingEdits = {
        ...workingEdits,
        masks: workingEdits.masks.map((m) => (m.id === id ? { ...m, ...patch } : m)),
      };
      if (commit) {
        const m = workingEdits.masks.find((x) => x.id === id);
        commitEdits(m ? `Moved ${m.name}` : 'Updated spot', workingEdits);
      }
      renderStage(!commit);
    },
    onTapCreateSpot: (nx, ny) => {
      if (workingEdits.masks.length >= 8) {
        cb.onNotify('Max 8 spots');
        return;
      }
      const dims = getOrientedDims();
      const m = createCircularRadialMask(nx, ny, dims.width, dims.height, workingEdits.masks.length + 1);
      const prevMode = fixState.mode;
      workingEdits = { ...workingEdits, masks: [...workingEdits.masks, m] };
      fixState = { ...fixState, mode: 'spot', selectedMaskId: m.id, showMaskOverlay: false };
      commitEdits(`Added ${m.name}`, workingEdits);
      if (prevMode !== 'spot') cb.onRouteChange?.('fix', 'spot');
      if (activeTab === 'fix') renderToolPanel();
      syncStageFlags();
      renderStage(false);
    },
    onSelectMask: (maskId) => {
      hapticTap();
      const prevMode = fixState.mode;
      fixState = { ...fixState, mode: 'spot', selectedMaskId: maskId };
      if (prevMode !== 'spot') cb.onRouteChange?.('fix', 'spot');
      if (activeTab === 'fix') renderToolPanel();
      syncStageFlags();
      renderStage(false);
    },
    onAddHealSpot: (spot) => {
      workingEdits = { ...workingEdits, healSpots: [...workingEdits.healSpots, spot] };
      commitEdits('Heal spot', workingEdits);
      fixHandle?.refreshHealCount();
      renderStage(false);
    },
    onPickColorAt: (sample) => {
      const bandId = hueToNearestChannel(sample.hue);
      const spec = HSL_CHANNELS.find((c) => c.id === bandId) ?? HSL_CHANNELS[0];
      const cur = workingEdits.hsl[bandId];
      workingEdits = {
        ...workingEdits,
        hsl: {
          ...workingEdits.hsl,
          [bandId]: {
            ...cur,
            targetHue: Math.round(((sample.hue % 360) + 360) % 360) % 360,
            targetSat: sample.sat,
            targetLum: sample.lum,
            hex: sample.hex,
            range: cur.range ?? spec.defaultRange,
          },
        },
      };
      colourActiveBand = bandId;
      colorMarkerPos = { x: sample.x, y: sample.y, hex: sample.hex };
      colourHandle?.syncFromSample(bandId);
      photoCanvas.syncFlags({
        directColorPick: activeTab === 'colour',
        colorSampleMarker: {
          x: sample.x,
          y: sample.y,
          hex: sample.hex,
          label: formatColourSampleLabel(workingEdits, colourActiveBand, colourActiveParam),
        },
      });
      commitEdits(`Picked ${spec.label}`, workingEdits);
      renderStage(false);
    },
    onRgbHistogram: (hist) => {
      fixHandle?.setHistogram(hist);
    },
  });

  const historyPill = document.createElement('div');
  historyPill.className = 'oms-history-pill oms-fade-on-scrub';
  historyPill.setAttribute('role', 'status');
  historyPill.setAttribute('aria-live', 'polite');
  let historyPillTimer = 0;

  const showHistoryPill = (kind: 'undo' | 'redo', label: string) => {
    const zoomVisible = Boolean(stageCol.querySelector('.oms-zoom-pill:not([hidden])'));
    historyPill.classList.toggle('is-below-zoom', zoomVisible);
    historyPill.innerHTML = `<span class="oms-hist-pill-ic" aria-hidden="true">${kind === 'undo' ? ICONS.undo : ICONS.redo}</span><span class="oms-hist-pill-verb">${kind === 'undo' ? 'Undo' : 'Redo'}</span><span class="oms-hist-pill-sep" aria-hidden="true">·</span>`;
    const lblSpan = document.createElement('span');
    lblSpan.className = 'oms-hist-pill-lbl';
    lblSpan.textContent = label;
    historyPill.appendChild(lblSpan);
    clearTimeout(historyPillTimer);
    historyPill.classList.add('is-show');
    historyPillTimer = window.setTimeout(() => {
      historyPill.classList.remove('is-show');
    }, 1500);
  };

  stageCol.append(photoCanvas.el, historyPill);

  // Right Inspector (Desktop: persistent top Film 4-col grid -> middle 4-tab bar -> bottom tool panel)
  // Bottom Dock (Mobile: active panel -> 5-tab bar)
  const dock = document.createElement('div');
  dock.className = 'oms-dock';

  const desktopFilmHost = document.createElement('div');
  desktopFilmHost.className = 'oms-desktop-film-host';
  desktopFilmHost.hidden = !isDesktop;

  const panelHost = document.createElement('div');
  panelHost.className = 'oms-panel-host';

  const desktopPadHost = document.createElement('div');
  desktopPadHost.className = 'oms-desktop-pad-host';
  desktopPadHost.hidden = true;

  const syncStageFlags = () => {
    const isFixTab = activeTab === 'fix';
    const isHealSub = isFixTab && fixState.mode === 'whole' && fixState.expanded && fixState.wholeProTab === 'heal';
    const isSpotMode = isFixTab && fixState.mode === 'spot';
    const selMask = isSpotMode
      ? (workingEdits.masks.find((m) => m.id === fixState.selectedMaskId) ?? workingEdits.masks[0])
      : undefined;
    photoCanvas.syncFlags({
      isCropMode: activeTab === 'crop',
      isMaskMode: isSpotMode,
      selectedMaskId: selMask?.id ?? null,
      showMaskOverlay: isSpotMode && fixState.showMaskOverlay,
      isRetouchMode: isHealSub,
      fixSpotHint: isFixTab && !isHealSub && fixState.mode === 'whole' && workingEdits.masks.length === 0,
      tapToCreateSpot: isFixTab && !isHealSub && fixState.mode === 'whole' && workingEdits.masks.length === 0,
      pickExistingSpot: isFixTab && !isHealSub && workingEdits.masks.length > 0,
      spotReadoutLabel: isSpotMode && selMask ? formatSpotPillLabel(selMask, fixState.activeParamKey) : null,
      directColorPick: activeTab === 'colour',
      colorSampleMarker:
        activeTab === 'colour' && colorMarkerPos
          ? {
              x: colorMarkerPos.x,
              y: colorMarkerPos.y,
              hex: colorMarkerPos.hex,
              label: formatColourSampleLabel(workingEdits, colourActiveBand, colourActiveParam),
            }
          : null,
    });
  };

  const dockFx = document.createElement('div');
  dockFx.className = 'oms-dock-fx';
  dockFx.setAttribute('aria-hidden', 'true');
  dockFx.innerHTML = '<span class="oms-dock-fx-a"></span><span class="oms-dock-fx-b"></span>';
  let dockFxTimer = 0;

  const triggerDockFx = (tab: EditorTab, btn?: HTMLButtonElement) => {
    let tapX = dock.clientWidth * 0.5;
    if (btn) {
      const dr = dock.getBoundingClientRect();
      const br = btn.getBoundingClientRect();
      if (dr.width > 0 && br.width > 0) {
        tapX = br.left + br.width * 0.5 - dr.left;
      }
    }
    if (dockFxTimer) window.clearTimeout(dockFxTimer);
    dockFx.classList.remove('is-playing');
    dockFx.dataset.fxTab = tab;
    dockFx.style.setProperty('--oms-tap-x', `${Math.round(tapX)}px`);
    void dockFx.offsetWidth;
    dockFx.classList.add('is-playing');
    dockFxTimer = window.setTimeout(() => {
      dockFx.classList.remove('is-playing');
      dockFxTimer = 0;
    }, 1000);
  };

  dock.dataset.dockTab = activeTab;

  const toolbarNav = createToolbarNav(
    activeTab,
    (tab) => {
      if (isDesktop && tab === 'film') return;
      if (activeTab === tab) return;
      activeTab = tab;
      dock.dataset.dockTab = tab;
      fixState = { ...fixState, expanded: false };
      colourActiveTab = 'basic';
      pendingColourTab = null;
      pendingFixGroup = null;
      if (tab !== 'colour') colorMarkerPos = null;
      toolbarNav.setActive(tab);
      renderToolPanel();
      syncStageFlags();
      renderStage(false);
      cb.onRouteChange?.(activeTab, getCurrentSub());
    },
    {
      desktopExcludeFilm: true,
      onTap: (tab, btn) => {
        if (isDesktop && tab === 'film') return;
        triggerDockFx(tab, btn);
      },
    },
  );

  // Desktop order: top Film grid -> settings -> optional docked Magic Pad (tall displays) -> lower toolbar.
  // Mobile order: tool panel -> nav bar.
  dock.append(dockFx, desktopFilmHost, panelHost, desktopPadHost, toolbarNav.el);
  workspace.append(stageCol, dock);

  // Hidden preset file input (.cube / .xmp)
  const presetInput = document.createElement('input');
  presetInput.type = 'file';
  presetInput.accept = '.cube,.xmp';
  presetInput.multiple = true;
  presetInput.hidden = true;
  presetInput.addEventListener('change', async () => {
    const files = Array.from(presetInput.files || []);
    presetInput.value = '';
    for (const file of files) {
      try {
        const text = await file.text();
        if (/\.cube$/i.test(file.name)) {
          const { title, lut } = parseCubeLut(text);
          const name = title || file.name.replace(/\.cube$/i, '');
          const look: FilmLook = {
            id: `user-cube-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name,
            shortName: name.length > 14 ? name.slice(0, 12).trim() + '…' : name,
            category: 'custom',
            stockSpec: '3D LUT',
            description: `Imported 3D LUT (${file.name}).`,
            isUser: true,
            customLutBytes: Array.from(lut33ToBytes(lut)),
          };
          cb.onSaveUserLook(look);
          cb.onNotify(`Imported "${name}"`);
        } else if (/\.xmp$/i.test(file.name)) {
          const look = parseXmpPreset(text, file.name);
          cb.onSaveUserLook(look);
          cb.onNotify(`Imported "${look.name}"`);
        }
      } catch (err) {
        cb.onNotify(err instanceof Error ? err.message : 'Import failed');
      }
    }
    desktopLooksHandle?.refresh();
    mobileLooksHandle?.refresh();
  });

  const backupInput = document.createElement('input');
  backupInput.type = 'file';
  backupInput.accept = '.zip,application/zip';
  backupInput.hidden = true;
  backupInput.addEventListener('change', async () => {
    const file = backupInput.files?.[0];
    backupInput.value = '';
    if (file) await cb.onRestoreBackup(file);
  });

  root.append(topBar, workspace, presetInput, backupInput);
  container.innerHTML = '';
  container.appendChild(root);

  const flushSave = () => {
    clearTimeout(saveTimer);
    const editsSnap = cloneEditState(workingEdits);
    const histSnap = cloneHistory(history);
    photo.edits = editsSnap;
    photo.history = histSnap;
    void cb.onSaveEdits(photo.id, editsSnap, histSnap);
  };

  const scheduleSave = () => {
    clearTimeout(saveTimer);
    saveTimer = window.setTimeout(flushSave, 220);
  };

  const commitEdits = (label: string, next: EditState = workingEdits) => {
    workingEdits = cloneEditState(next);
    history = pushHistory(history, workingEdits, label);
    syncChrome();
    scheduleSave();
  };

  const buildLooksCallbacks = (variant: 'mobile' | 'desktop') => ({
    getEdits: () => workingEdits,
    getUserLooks: cb.getUserLooks,
    getFavouriteLookIds: cb.getFavouriteLookIds,
    getThumbSource: () => workSource,
    variant,
    ...(variant === 'desktop'
      ? {
          initialCollapsed: desktopLooksCollapsed,
          onToggleCollapsed: (collapsed: boolean) => {
            desktopLooksCollapsed = collapsed;
            writeDesktopLooksCollapsed(collapsed);
            desktopFilmHost.classList.toggle('is-collapsed', collapsed);
          },
        }
      : {}),
    onSelectLook: (look: FilmLook) => {
      const prevLook = getLookById(workingEdits.lookId, cb.getUserLooks());
      const next = applyLookSelection(workingEdits, prevLook, look, photo.width, photo.height);
      commitEdits(look.id === 'original' ? 'Original' : look.shortName, next);
      desktopLooksHandle?.syncSelection();
      mobileLooksHandle?.syncSelection();
      effectsHandle?.syncValues();
      fixHandle?.syncValues();
      colourHandle?.syncValues();
      renderStage(false);
    },
    onStrengthInput: (val: number) => {
      workingEdits = { ...workingEdits, lookStrength: val };
      renderStage(false);
    },
    onStrengthCommit: (look: FilmLook, val: number) => {
      workingEdits = { ...workingEdits, lookStrength: val };
      commitEdits(`${look.shortName} ${Math.round(val)}`, workingEdits);
      desktopLooksHandle?.syncSelection();
      mobileLooksHandle?.syncSelection();
    },
    onImportPreset: () => presetInput.click(),
    onSaveRecipe: (name: string) => {
      const recipeEdits = cloneEditState(workingEdits);
      delete (recipeEdits as Partial<EditState>).crop;
      const look: FilmLook = {
        id: `user-recipe-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name,
        shortName: name.length > 14 ? name.slice(0, 12).trim() + '…' : name,
        category: 'custom',
        stockSpec: 'RECIPE',
        description: 'Custom saved darkroom recipe.',
        isUser: true,
        recipeEdits,
      };
      cb.onSaveUserLook(look);
      workingEdits = { ...workingEdits, lookId: look.id, lookStrength: 100 };
      commitEdits(`Saved "${look.shortName}"`, workingEdits);
      desktopLooksHandle?.refresh();
      mobileLooksHandle?.refresh();
      cb.onNotify(`Saved "${name}"`);
    },
    onToggleFavouriteLook: (id: string) => {
      cb.onToggleFavouriteLook(id);
      desktopLooksHandle?.syncSelection();
      mobileLooksHandle?.syncSelection();
    },
    onDeleteUserLook: (id: string) => {
      cb.onDeleteUserLook(id);
      if (workingEdits.lookId === id) {
        workingEdits = { ...workingEdits, lookId: 'original', lookStrength: 100 };
        commitEdits('Removed custom look', workingEdits);
      }
      desktopLooksHandle?.refresh();
      mobileLooksHandle?.refresh();
      cb.onNotify('Removed custom look');
    },
  });

  const mountDesktopFilm = () => {
    desktopLooksHandle?.dispose();
    desktopLooksHandle = null;
    desktopFilmHost.innerHTML = '';
    if (!isDesktop) {
      desktopFilmHost.hidden = true;
      desktopFilmHost.classList.remove('is-collapsed');
      return;
    }
    desktopFilmHost.hidden = false;
    desktopFilmHost.classList.toggle('is-collapsed', desktopLooksCollapsed);
    desktopLooksHandle = createLooksPanel(buildLooksCallbacks('desktop'));
    desktopFilmHost.appendChild(desktopLooksHandle.el);
  };

  let stageRaf = 0;
  let stageCoarsePending = true;

  const renderStageNow = async (coarseHsl = false) => {
    const isFixTab = activeTab === 'fix';
    const isHealSub = isFixTab && fixState.mode === 'whole' && fixState.expanded && fixState.wholeProTab === 'heal';
    const isSpotMode = isFixTab && fixState.mode === 'spot';
    const fixDialsVisible = isFixTab && !fixState.expanded && (isTallDesktop || !fixState.padMode);
    const selMask = isSpotMode
      ? (workingEdits.masks.find((m) => m.id === fixState.selectedMaskId) ?? workingEdits.masks[0])
      : undefined;
    const sampleMarker: ColorSampleMarker | null =
      activeTab === 'colour' && colorMarkerPos
        ? {
            x: colorMarkerPos.x,
            y: colorMarkerPos.y,
            hex: colorMarkerPos.hex,
            label: formatColourSampleLabel(workingEdits, colourActiveBand, colourActiveParam),
          }
        : null;

    await photoCanvas.render({
      isCropMode: activeTab === 'crop',
      showOriginal: false,
      splitCompare,
      showHistogram,
      needRgbHistogram: isDesktop && fixDialsVisible,
      isMaskMode: isSpotMode,
      selectedMaskId: selMask?.id ?? null,
      showMaskOverlay: isSpotMode && fixState.showMaskOverlay,
      isRetouchMode: isHealSub,
      fixSpotHint: isFixTab && !isHealSub && fixState.mode === 'whole' && workingEdits.masks.length === 0,
      tapToCreateSpot: isFixTab && !isHealSub && fixState.mode === 'whole' && workingEdits.masks.length === 0,
      pickExistingSpot: isFixTab && !isHealSub && workingEdits.masks.length > 0,
      spotReadoutLabel: isSpotMode && selMask ? formatSpotPillLabel(selMask, fixState.activeParamKey) : null,
      directColorPick: activeTab === 'colour',
      colorSampleMarker: sampleMarker,
      healSize: healState.brushSize,
      healFeather: healState.feather,
      coarseHsl,
    });
  };

  const renderStage = (coarseHsl = false): void => {
    if (!coarseHsl) stageCoarsePending = false;
    if (stageRaf) return;
    const tick = () => {
      if (photoCanvas.isGpuBusy()) {
        stageRaf = requestAnimationFrame(tick);
        return;
      }
      const coarse = stageCoarsePending;
      stageRaf = 0;
      stageCoarsePending = true;
      void renderStageNow(coarse);
    };
    stageRaf = requestAnimationFrame(tick);
  };

  const syncChromeInsets = () => {
    root.style.setProperty('--oms-top-h', `${topBar.offsetHeight}px`);
    root.style.setProperty('--oms-dock-h', `${dock.offsetHeight}px`);
  };
  const chromeRo = typeof ResizeObserver === 'function' ? new ResizeObserver(syncChromeInsets) : null;
  chromeRo?.observe(topBar);
  chromeRo?.observe(dock);

  const syncChrome = () => {
    const isCrop = activeTab === 'crop';
    const canUndo = history.index > 0;
    const canRedo = history.index < history.entries.length - 1;

    const undoBtn = topBar.querySelector<HTMLButtonElement>('[data-tb="undo"]');
    const redoBtn = topBar.querySelector<HTMLButtonElement>('[data-tb="redo"]');
    const splitBtn = topBar.querySelector<HTMLButtonElement>('[data-tb="split"]');
    if (undoBtn) undoBtn.disabled = !canUndo;
    if (redoBtn) redoBtn.disabled = !canRedo;
    if (splitBtn) splitBtn.disabled = isCrop;
    splitBtn?.classList.toggle('is-on', splitCompare && !isCrop);

    toolbarNav.setActive(activeTab);
    toolbarNav.setModified({
      film: workingEdits.lookId !== 'original',
      effects: isEffectsModified(workingEdits),
      fix: isFixModified(workingEdits),
      colour: isColourModified(workingEdits),
      crop: isCropModified(workingEdits),
    });
  };

  const addMaskByType = (type: 'radial' | 'linear' | 'brush') => {
    if (workingEdits.masks.length >= 8) {
      cb.onNotify('Max 8 spots');
      return;
    }
    const dims = getOrientedDims();
    const idx = workingEdits.masks.length + 1;
    const candidates: readonly (readonly [number, number])[] = [
      [0.5, 0.5],
      [0.62, 0.42],
      [0.38, 0.58],
      [0.62, 0.58],
      [0.38, 0.42],
      [0.5, 0.34],
      [0.5, 0.66],
      [0.28, 0.5],
    ];
    const [sx, sy] =
      candidates.find(([cx, cy]) =>
        workingEdits.masks.every((ex) => Math.hypot(ex.x - cx, ex.y - cy) >= 0.08),
      ) ?? [0.5, 0.5];
    const m: MaskLayer =
      type === 'radial'
        ? createCircularRadialMask(sx, sy, dims.width, dims.height, idx)
        : {
            id: `m-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name: type === 'linear' ? `Grad ${idx}` : `Brush ${idx}`,
            type,
            enabled: true,
            inverted: false,
            x: sx,
            y: sy,
            radiusX: 0.25,
            radiusY: 0.25,
            angle: 90,
            feather: 55,
            brushSize: 40,
            strokes: type === 'brush' ? [] : undefined,
            exposure: 0,
            contrast: 0,
            temperature: 0,
            highlights: 0,
            shadows: 0,
            saturation: 0,
          };
    workingEdits = { ...workingEdits, masks: [...workingEdits.masks, m] };
    fixState = { ...fixState, mode: 'spot', selectedMaskId: m.id };
    commitEdits(`Added ${m.name}`, workingEdits);
    syncStageFlags();
    renderStage(false);
  };

  const deleteSelectedMask = () => {
    const targetId = fixState.selectedMaskId ?? workingEdits.masks[0]?.id;
    if (!targetId) return;
    const prevMode = fixState.mode;
    const nextMasks = workingEdits.masks.filter((m) => m.id !== targetId);
    workingEdits = { ...workingEdits, masks: nextMasks };
    if (nextMasks.length === 0) {
      fixState = { ...fixState, mode: 'whole', selectedMaskId: null, showMaskOverlay: false, expanded: false };
      if (prevMode === 'spot') cb.onRouteChange?.('fix', undefined, { preferBack: true });
    } else {
      fixState = { ...fixState, selectedMaskId: nextMasks[0].id };
    }
    commitEdits('Removed spot', workingEdits);
    syncStageFlags();
    renderStage(false);
  };

  const disposeToolPanel = () => {
    mobileLooksHandle?.dispose();
    mobileLooksHandle = null;
    effectsHandle?.dispose();
    effectsHandle = null;
    fixHandle?.dispose();
    fixHandle = null;
    colourHandle?.dispose();
    colourHandle = null;
    cropHandle = null;
    panelHost.innerHTML = '';
    desktopPadHost.innerHTML = '';
    desktopPadHost.hidden = true;
  };

  const renderToolPanel = () => {
    disposeToolPanel();
    syncChrome();
    root.dataset.activeTab = activeTab;
    dock.dataset.dockTab = activeTab;

    if (activeTab === 'film') {
      mobileLooksHandle = createLooksPanel(buildLooksCallbacks('mobile'));
      panelHost.appendChild(mobileLooksHandle.el);
      return;
    }

    if (activeTab === 'effects') {
      effectsHandle = createEffectsPanel({
        getEdits: () => workingEdits,
        getPadMode: () => padModes.effects,
        onTogglePadMode: () => {
          padModes.effects = !padModes.effects;
        },
        dockedPadHost: desktopPadHost,
        canDockPad: () => isTallDesktop,
        isDockedPadOpen: () => isTallDesktop && desktopPadDocked,
        onToggleDockedPad: () => {
          desktopPadDocked = !desktopPadDocked;
        },
        getWorkSource: () => workSource,
        getActiveLook: () => {
          const l = getLookById(workingEdits.lookId, cb.getUserLooks());
          return { name: l.name, isOriginal: l.id === 'original' };
        },
        onPatch: (patch, commitLabel) => {
          workingEdits = { ...workingEdits, ...patch };
          if (commitLabel) commitEdits(commitLabel, workingEdits);
          else syncChrome();
          renderStage(false);
        },
      });
      panelHost.appendChild(effectsHandle.el);
      return;
    }

    if (activeTab === 'fix') {
      const scrollGroup = pendingFixGroup;
      pendingFixGroup = null;
      fixHandle = createFixPanel({
        getEdits: () => workingEdits,
        getState: () => fixState,
        getHealState: () => healState,
        getOrientedDims,
        getWorkSource: () => workSource,
        getLumaHistogram: () => photoCanvas.getLumaHistogram(),
        getRgbHistogram: () => photoCanvas.getRgbHistogram(),
        dockedPadHost: desktopPadHost,
        canDockPad: () => isTallDesktop,
        isDockedPadOpen: () => isTallDesktop && desktopPadDocked,
        onToggleDockedPad: () => {
          desktopPadDocked = !desktopPadDocked;
        },
        initialScrollGroup: scrollGroup,
        onStateChange: (next, rerender) => {
          const prevSub = getCurrentSub();
          const prevExpanded = fixState.expanded;
          fixState = { ...fixState, ...next };
          padModes.fix = fixState.padMode;
          const nextSub = getCurrentSub();
          if (activeTab === 'fix' && nextSub !== prevSub) {
            cb.onRouteChange?.('fix', nextSub, { preferBack: prevExpanded && !fixState.expanded });
          }
          if (activeTab === 'fix' && fixState.mode === 'spot') {
            const selMask = workingEdits.masks.find((m) => m.id === fixState.selectedMaskId) ?? workingEdits.masks[0];
            photoCanvas.setSpotReadout(selMask ? formatSpotPillLabel(selMask, fixState.activeParamKey) : null);
          }
          if (rerender) {
            syncStageFlags();
            renderStage(false);
          }
        },
        onHealStateChange: (next) => {
          healState = next;
        },
        onPatch: (patch, commitLabel) => {
          workingEdits = { ...workingEdits, ...patch };
          if (activeTab === 'fix' && fixState.mode === 'spot') {
            const selMask = workingEdits.masks.find((m) => m.id === fixState.selectedMaskId) ?? workingEdits.masks[0];
            photoCanvas.setSpotReadout(selMask ? formatSpotPillLabel(selMask, fixState.activeParamKey) : null);
          }
          if (commitLabel) commitEdits(commitLabel, workingEdits);
          else syncChrome();
          if (commitLabel === 'Added spot') syncStageFlags();
          renderStage(false);
        },
        onAddMask: addMaskByType,
        onDeleteSelectedMask: deleteSelectedMask,
        onSpotsChange: (spots, commitLabel) => {
          workingEdits = { ...workingEdits, healSpots: spots };
          if (commitLabel) commitEdits(commitLabel, workingEdits);
          else syncChrome();
          renderStage(false);
        },
        onNotify: cb.onNotify,
      });
      panelHost.appendChild(fixHandle.el);
      return;
    }

    if (activeTab === 'colour') {
      const openTab: ColourTab = pendingColourTab ?? colourActiveTab;
      pendingColourTab = null;
      colourActiveTab = openTab;
      colourHandle = createColourPanel({
        currentPhotoId: photo.id,
        getLibrary: cb.getLibrary,
        getEdits: () => workingEdits,
        getWorkSource: () => workSource,
        getHistogram: () => photoCanvas.getHueHistogram(),
        getActiveBand: () => colourActiveBand,
        getActiveParam: () => colourActiveParam,
        getPadMode: () => padModes.colour,
        initialTab: openTab,
        onTabChange: (tab) => {
          colourActiveTab = tab;
          cb.onRouteChange?.('colour', tab === 'basic' ? undefined : tab);
        },
        onTogglePadMode: () => {
          padModes.colour = !padModes.colour;
        },
        dockedPadHost: desktopPadHost,
        canDockPad: () => isTallDesktop,
        isDockedPadOpen: () => isTallDesktop && desktopPadDocked,
        onToggleDockedPad: () => {
          desktopPadDocked = !desktopPadDocked;
        },
        onActiveChange: (band, param) => {
          colourActiveBand = band;
          colourActiveParam = param;
          if (activeTab === 'colour' && colorMarkerPos) {
            photoCanvas.setColorMarkerLabel(formatColourSampleLabel(workingEdits, colourActiveBand, colourActiveParam));
            renderStage(true);
          }
        },
        onPatch: (patch, coarse = false, commitLabel) => {
          workingEdits = { ...workingEdits, ...patch };
          if (
            fixState.autoAppliedSnapshot
            && ('temperature' in patch || 'tint' in patch || 'vibrance' in patch)
          ) {
            fixState = { ...fixState, autoAppliedSnapshot: null };
          }
          if (activeTab === 'colour' && colorMarkerPos) {
            photoCanvas.setColorMarkerLabel(formatColourSampleLabel(workingEdits, colourActiveBand, colourActiveParam));
          }
          if (commitLabel) commitEdits(commitLabel, workingEdits);
          else syncChrome();
          renderStage(coarse);
        },
        onWheelsChange: (nextWheels, commitLabel) => {
          workingEdits = { ...workingEdits, wheels: nextWheels };
          if (commitLabel) commitEdits(commitLabel, workingEdits);
          else syncChrome();
          renderStage(false);
        },
        onColorCopyChange: (grade, commitLabel) => {
          workingEdits = { ...workingEdits, colorCopy: grade };
          if (commitLabel) commitEdits(commitLabel, workingEdits);
          else syncChrome();
          renderStage(false);
        },
        onResetAllColour: () => {
          if (!isColourModified(workingEdits)) return;
          workingEdits = {
            ...workingEdits,
            temperature: 0,
            tint: 0,
            vibrance: 0,
            saturation: 0,
            skinTone: 0,
            hsl: createDefaultHsl(),
            pointColor: createDefaultPointColor(),
            wheels: createDefaultWheels(),
            colorCopy: createDefaultColorCopy(),
          };
          fixState = { ...fixState, autoAppliedSnapshot: null };
          colorMarkerPos = null;
          commitEdits('Reset Colour', workingEdits);
          syncAllAfterEdit();
          renderStage(false);
          cb.onNotify('Reset Colour');
        },
        onNotify: cb.onNotify,
      });
      panelHost.appendChild(colourHandle.el);
      return;
    }

    if (activeTab === 'crop') {
      cropHandle = createCropPanel(
        workSource?.width || photo.width,
        workSource?.height || photo.height,
        () => workingEdits,
        (nextCrop, commitLabel) => {
          workingEdits = { ...workingEdits, crop: nextCrop };
          if (commitLabel) commitEdits(commitLabel, workingEdits);
          else syncChrome();
          renderStage(false);
        },
      );
      panelHost.appendChild(cropHandle.el);
    }
  };

  // Preserve open preset-creation form on Undo/Redo/History jumps!
  const syncAllAfterEdit = () => {
    syncChrome();
    desktopLooksHandle?.syncSelection();
    mobileLooksHandle?.syncSelection();
    effectsHandle?.syncValues();
    fixHandle?.syncValues();
    colourHandle?.syncValues();
    cropHandle?.syncValues();
    syncStageFlags();
  };

  const applyUndo = () => {
    if (history.index <= 0) return;
    hapticTap();
    const undoneLabel = history.entries[history.index].label;
    history = undoHistory(history);
    workingEdits = cloneEditState(getPresentState(history));
    if (workingEdits.masks.length === 0) {
      fixState = { ...fixState, selectedMaskId: null, mode: 'whole', showMaskOverlay: false, autoAppliedSnapshot: null };
    } else if (fixState.selectedMaskId && !workingEdits.masks.some((m) => m.id === fixState.selectedMaskId)) {
      fixState = { ...fixState, selectedMaskId: workingEdits.masks[0].id, autoAppliedSnapshot: null };
    } else {
      fixState = { ...fixState, autoAppliedSnapshot: null };
    }
    if (!isHslModified(workingEdits)) colorMarkerPos = null;
    syncAllAfterEdit();
    renderStage(false);
    flushSave();
    showHistoryPill('undo', undoneLabel);
  };

  const applyRedo = () => {
    if (history.index >= history.entries.length - 1) return;
    hapticTap();
    history = redoHistory(history);
    const redoneLabel = history.entries[history.index].label;
    workingEdits = cloneEditState(getPresentState(history));
    if (workingEdits.masks.length === 0) {
      fixState = { ...fixState, selectedMaskId: null, mode: 'whole', showMaskOverlay: false, autoAppliedSnapshot: null };
    } else if (fixState.selectedMaskId && !workingEdits.masks.some((m) => m.id === fixState.selectedMaskId)) {
      fixState = { ...fixState, selectedMaskId: workingEdits.masks[0].id, autoAppliedSnapshot: null };
    } else {
      fixState = { ...fixState, autoAppliedSnapshot: null };
    }
    if (!isHslModified(workingEdits)) colorMarkerPos = null;
    syncAllAfterEdit();
    renderStage(false);
    flushSave();
    showHistoryPill('redo', redoneLabel);
  };

  const flushEdits = (): Promise<void> => {
    clearTimeout(saveTimer);
    if (JSON.stringify(workingEdits) !== JSON.stringify(getPresentState(history))) {
      history = pushHistory(history, workingEdits, 'Edits');
    }
    const editsSnap = cloneEditState(workingEdits);
    const histSnap = cloneHistory(history);
    photo.edits = editsSnap;
    photo.history = histSnap;
    return cb.onSaveEdits(photo.id, editsSnap, histSnap);
  };

  // Top bar actions
  topBar.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-tb]');
    if (!btn) return;
    const act = btn.dataset.tb;
    if (act === 'back') {
      void flushEdits().finally(() => cb.onBack());
      return;
    }
    if (act === 'undo') applyUndo();
    else if (act === 'redo') applyRedo();
    else if (act === 'split') {
      hapticTap();
      splitCompare = !splitCompare;
      syncChrome();
      renderStage(false);
    } else if (act === 'more') {
      const dims = photoCanvas.getOutputDimensions();
      openMoreSheet({
        photo: { ...photo, edits: workingEdits },
        dims: dims.width ? dims : { width: photo.width, height: photo.height },
        hasCopiedEdits: cb.hasCopiedEdits(),
        historyCount: history.entries.length - 1,
        showHistogram,
        onToggleHistogram: () => {
          showHistogram = !showHistogram;
          renderStage(false);
        },
        onToggleFavourite: () => {
          void cb.onToggleFavouritePhoto(photo.id).then(() => {
            photo.favourite = !photo.favourite;
            cb.onNotify(photo.favourite ? 'Added to favourites' : 'Removed from favourites');
          });
        },
        onOpenStyles: () => openThemeShowcaseModal(),
        onOpenProTool: (tool) => {
          pendingColourTab = null;
          pendingFixGroup = null;
          if (tool === 'detail') {
            activeTab = 'fix';
            colorMarkerPos = null;
            pendingFixGroup = 'detail';
            fixState = { ...fixState, mode: 'whole', expanded: false, padMode: false };
          } else if (tool === 'curves' || tool === 'heal') {
            activeTab = 'fix';
            colorMarkerPos = null;
            fixState = { ...fixState, mode: 'whole', expanded: true, padMode: false, wholeProTab: tool };
          } else if (tool === 'wheels') {
            activeTab = 'colour';
            fixState = { ...fixState, expanded: false };
            colourActiveTab = 'wheels';
            pendingColourTab = 'wheels';
          }
          renderToolPanel();
          syncStageFlags();
          renderStage(false);
          cb.onRouteChange?.(activeTab, getCurrentSub());
        },
        onImportPreset: () => presetInput.click(),
        onOpenColorCopy: () => {
          activeTab = 'colour';
          colourActiveTab = 'match';
          pendingColourTab = 'match';
          fixState = { ...fixState, expanded: false };
          colorMarkerPos = null;
          renderToolPanel();
          syncStageFlags();
          renderStage(false);
          cb.onRouteChange?.(activeTab, getCurrentSub());
        },
        onOpenHistory: () => {
          openHistorySheet(
            history,
            (idx) => {
              history = jumpHistory(history, idx);
              workingEdits = cloneEditState(getPresentState(history));
              syncAllAfterEdit();
              renderStage(false);
              scheduleSave();
            },
            applyUndo,
            applyRedo,
          );
        },
        onCopyEdits: () => {
          cb.onCopyEdits(workingEdits);
          cb.onNotify('Copied edits');
        },
        onPasteEdits: () => {
          const pasted = cb.onPasteEdits();
          if (!pasted) return;
          pasted.crop = workingEdits.crop;
          commitEdits('Pasted edits', pasted);
          syncAllAfterEdit();
          renderStage(false);
          cb.onNotify('Pasted edits');
        },
        onResetAll: () => {
          const fresh = createDefaultEditState(photo.width, photo.height);
          workingEdits = cloneEditState(fresh);
          history = createHistory(fresh);
          colorMarkerPos = null;
          pendingColourTab = null;
          pendingFixGroup = null;
          fixState = {
            ...fixState,
            mode: 'whole',
            expanded: false,
            selectedMaskId: null,
            showMaskOverlay: false,
            autoAppliedSnapshot: null,
          };
          renderToolPanel();
          syncAllAfterEdit();
          renderStage(false);
          flushSave();
          cb.onNotify('Reset all edits');
        },
        onExportBackup: () => void cb.onExportBackup(),
        onRestoreBackup: () => backupInput.click(),
      });
    } else if (act === 'export-menu') {
      toggleShareMenu();
    } else if (act === 'export') {
      closeShareMenu();
      void runDirectShare();
    }
  });

  // Flat split-Share dropdown menu (Save photo + Options...)
  let shareMenuOpen = false;
  let exportBusy = false;
  let cleanupShareClose: (() => void) | null = null;
  const shareMenu = document.createElement('div');
  shareMenu.className = 'oms-popover-menu oms-share-menu';
  shareMenu.setAttribute('role', 'menu');
  shareMenu.hidden = true;
  shareMenu.innerHTML = `
    <button type="button" class="oms-popover-item" role="menuitem" data-share-act="download">
      <span class="oms-popover-item-txt"><strong>Save photo</strong><small>Full size JPEG · Direct download</small></span>
    </button>
    <div class="oms-popover-divider" role="separator"></div>
    <button type="button" class="oms-popover-item" role="menuitem" data-share-act="options">
      <span class="oms-popover-item-txt"><strong>Options…</strong><small>Format, size &amp; quality</small></span>
    </button>`;
  document.body.appendChild(shareMenu);

  const shareSplitEl = topBar.querySelector<HTMLElement>('.oms-share-split');
  const shareMainBtn = topBar.querySelector<HTMLButtonElement>('[data-tb="export"]');
  const shareCaretBtn = topBar.querySelector<HTMLButtonElement>('[data-tb="export-menu"]');

  const closeShareMenu = () => {
    if (!shareMenuOpen) return;
    shareMenuOpen = false;
    cleanupShareClose?.();
    cleanupShareClose = null;
    shareMenu.hidden = true;
    shareCaretBtn?.setAttribute('aria-expanded', 'false');
    shareCaretBtn?.classList.remove('is-open');
  };

  const toggleShareMenu = () => {
    if (exportBusy) return;
    if (shareMenuOpen) {
      closeShareMenu();
      return;
    }
    shareMenuOpen = true;
    if (shareSplitEl) {
      const r = shareSplitEl.getBoundingClientRect();
      shareMenu.style.top = `${Math.round(r.bottom + 6)}px`;
      shareMenu.style.right = `${Math.max(12, Math.round(window.innerWidth - r.right))}px`;
      shareMenu.style.left = 'auto';
      shareMenu.style.bottom = 'auto';
      shareMenu.hidden = false;
      shareCaretBtn?.setAttribute('aria-expanded', 'true');
      shareCaretBtn?.classList.add('is-open');
      cleanupShareClose?.();
      cleanupShareClose = registerOverlayClose(() => closeShareMenu());
    }
  };

  const setExportBusy = (busy: boolean, label = 'Share') => {
    exportBusy = busy;
    if (shareMainBtn) {
      shareMainBtn.disabled = busy;
      shareMainBtn.textContent = label;
    }
    if (shareCaretBtn) shareCaretBtn.disabled = busy;
  };

  const runExport = async (opts: ExportOptions, mode: 'share' | 'download') => {
    if (!fullSource) throw new Error('Photo still loading');
    const res = await engine.exportToBlob(fullSource, workingEdits, cb.getUserLooks(), opts);
    const ext = opts.format === 'image/png' ? 'png' : opts.format === 'image/webp' ? 'webp' : 'jpg';
    const filename = `${photo.name.replace(/[^a-zA-Z0-9._-]+/g, '_')}.${ext}`;
    if (mode === 'download') {
      triggerBlobDownload(res.blob, filename);
      await cb.onMarkExported(photo.id);
      cb.onNotify(`Saved ${filename} (${res.width}×${res.height})`);
      return res;
    }
    const outcome = await shareOrDownloadPhoto(res.blob, filename, photo.name);
    if (outcome !== 'cancelled') {
      await cb.onMarkExported(photo.id);
      cb.onNotify(
        outcome === 'download'
          ? `Saved ${filename} (${res.width}×${res.height})`
          : `Shared ${filename}`,
      );
    }
    return res;
  };

  const runDirectShare = async (mode: 'share' | 'download' = 'share') => {
    if (exportBusy) return;
    setExportBusy(true, mode === 'share' ? 'Sharing…' : 'Saving…');
    try {
      await runExport({ maxEdge: 0, format: 'image/jpeg', quality: 92 }, mode);
    } catch (err) {
      cb.onNotify(err instanceof Error ? err.message : 'Export failed');
    } finally {
      setExportBusy(false, 'Share');
    }
  };

  const openCompactExportOptions = () => {
    const dims = photoCanvas.getOutputDimensions();
    openExportSheet(
      dims.width || photo.width,
      dims.height || photo.height,
      (opts: ExportOptions, mode: 'share' | 'download') => runExport(opts, mode),
    );
  };

  shareMenu.addEventListener('click', (e) => {
    e.stopPropagation();
    const actBtn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-share-act]');
    if (!actBtn) return;
    const shareAct = actBtn.dataset.shareAct;
    closeShareMenu();
    if (shareAct === 'download') {
      void runDirectShare('download');
    } else if (shareAct === 'options') {
      openCompactExportOptions();
    }
  });

  const onShareDocClick = (e: MouseEvent) => {
    if (!shareMenuOpen) return;
    const t = e.target as Node;
    if (!shareMenu.contains(t) && !shareSplitEl?.contains(t)) closeShareMenu();
  };
  const onShareWinResize = () => {
    if (shareMenuOpen) closeShareMenu();
  };
  document.addEventListener('click', onShareDocClick);
  window.addEventListener('resize', onShareWinResize);

  // Responsive desktop <-> mobile and tall-desktop docked pad switches
  const onMediaChange = (e: MediaQueryListEvent) => {
    isDesktop = e.matches;
    if (isDesktop && activeTab === 'film') {
      activeTab = 'fix';
    }
    mountDesktopFilm();
    renderToolPanel();
    renderStage(false);
  };
  const syncTallDesktop = () => {
    const next = typeof window !== 'undefined' && shouldDockDesktopPad(window.innerWidth, window.innerHeight);
    if (next === isTallDesktop) return;
    isTallDesktop = next;
    renderToolPanel();
    renderStage(false);
  };
  desktopMq?.addEventListener('change', onMediaChange);
  tallDesktopMq?.addEventListener('change', syncTallDesktop);
  window.addEventListener('resize', syncTallDesktop);

  // Keyboard shortcuts
  const onKeyDown = (e: KeyboardEvent) => {
    const tag = (e.target as HTMLElement)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) applyRedo();
      else applyUndo();
    } else if (e.key === '\\') {
      photoCanvas.setPeekOriginal(true);
    } else if (e.key === '+' || e.key === '=') {
      photoCanvas.zoomIn();
    } else if (e.key === '-') {
      photoCanvas.zoomOut();
    } else if (e.key === '0') {
      photoCanvas.resetZoom();
    } else if (e.key === 'Escape') {
      if (!('CloseWatcher' in window)) {
        if (!dismissTopOverlay()) {
          closeShareMenu();
          document.querySelector('.oms-modal-ov')?.remove();
        }
      }
    }
  };
  const onKeyUp = (e: KeyboardEvent) => {
    if (e.key === '\\') photoCanvas.setPeekOriginal(false);
  };
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);

  // Load photo blob asynchronously
  let disposed = false;
  (async () => {
    try {
      const blob = await getPhotoOriginalBlob(photo);
      if (disposed) return;
      const decoded = await decodeBlobToDisplay(blob, photo.name, { isHeif: photo.isHeif });
      if (disposed) return;
      fullSource = decoded.image;
      workSource = downscaleToWorkingCanvas(decoded.image, 1600);
      photoCanvas.setSource(workSource);
      renderStage(false);
      (desktopLooksHandle as LooksPanelHandle | null)?.hydrateThumbs();
      (mobileLooksHandle as LooksPanelHandle | null)?.hydrateThumbs();
      (fixHandle as FixPanelHandle | null)?.syncValues();
      (effectsHandle as EffectsPanelHandle | null)?.syncValues();
      (colourHandle as ColourPanelHandle | null)?.syncValues();
    } catch (err) {
      if (!disposed) cb.onNotify(err instanceof Error ? err.message : 'Failed to load photo');
    }
  })();

  mountDesktopFilm();
  renderToolPanel();
  syncChromeInsets();

  const applyRoute = (tab: EditorTab, sub?: EditorSubRoute) => {
    closeShareMenu();
    const targetTab: EditorTab = isDesktop && tab === 'film' ? 'fix' : tab;
    let targetSub: EditorSubRoute | undefined;
    if (targetTab === 'fix') {
      if (sub === 'curves' || sub === 'heal') {
        targetSub = sub;
      } else if (sub === 'spot' && workingEdits.masks.length > 0) {
        targetSub = 'spot';
      }
    } else if (targetTab === 'colour') {
      if (sub === 'hsl' || sub === 'wheels' || sub === 'match') {
        targetSub = sub;
      }
    }

    if (targetTab === activeTab && targetSub === getCurrentSub()) return;

    activeTab = targetTab;
    dock.dataset.dockTab = targetTab;
    pendingFixGroup = null;
    if (targetTab !== 'colour') colorMarkerPos = null;

    if (targetTab === 'fix') {
      if (targetSub === 'curves' || targetSub === 'heal') {
        fixState = { ...fixState, mode: 'whole', expanded: true, padMode: false, wholeProTab: targetSub };
      } else if (targetSub === 'spot') {
        const validMaskId =
          fixState.selectedMaskId && workingEdits.masks.some((m) => m.id === fixState.selectedMaskId)
            ? fixState.selectedMaskId
            : (workingEdits.masks[0]?.id ?? null);
        fixState = { ...fixState, mode: 'spot', expanded: false, selectedMaskId: validMaskId };
      } else {
        fixState = { ...fixState, mode: 'whole', expanded: false };
      }
    } else {
      fixState = { ...fixState, expanded: false };
    }

    if (targetTab === 'colour') {
      const nextColourTab: ColourTab =
        targetSub === 'hsl' || targetSub === 'wheels' || targetSub === 'match' ? targetSub : 'basic';
      colourActiveTab = nextColourTab;
      pendingColourTab = nextColourTab;
    } else {
      colourActiveTab = 'basic';
      pendingColourTab = null;
    }

    toolbarNav.setActive(activeTab);
    renderToolPanel();
    syncStageFlags();
    renderStage(false);
  };

  return {
    getPhotoId: () => photo.id,
    applyRoute,
    flushEdits,
    dispose() {
      disposed = true;
      clearTimeout(saveTimer);
      clearTimeout(historyPillTimer);
      clearTimeout(dockFxTimer);
      if (stageRaf) cancelAnimationFrame(stageRaf);
      chromeRo?.disconnect();
      desktopMq?.removeEventListener('change', onMediaChange);
      tallDesktopMq?.removeEventListener('change', syncTallDesktop);
      window.removeEventListener('resize', syncTallDesktop);
      document.removeEventListener('click', onShareDocClick);
      window.removeEventListener('resize', onShareWinResize);
      cleanupShareClose?.();
      cleanupShareClose = null;
      shareMenu.remove();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      desktopLooksHandle?.dispose();
      disposeToolPanel();
      photoCanvas.dispose();
      if (fullSource && 'close' in fullSource && typeof fullSource.close === 'function') {
        fullSource.close();
      }
    },
  };
}
