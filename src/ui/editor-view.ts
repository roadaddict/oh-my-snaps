import { decodeBlobToDisplay, downscaleToWorkingCanvas } from '../engine/decoder.ts';
import {
  HSL_CHANNELS,
  cloneEditState,
  cloneHistory,
  createDefaultEditState,
  createHistory,
  getOrientedDimensions,
  getPresentState,
  hueToNearestChannel,
  hydrateHistory,
  isCropModified,
  isHslModified,
  isWheelsModified,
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
import { ICONS } from './icons.ts';
import { openColorCopyModal } from './modals/color-copy-modal.ts';
import { openExportSheet, type ExportOptions } from './modals/export-sheet.ts';
import { openHistorySheet } from './modals/history-sheet.ts';
import { openMoreSheet } from './modals/more-sheet.ts';
import {
  createColourPanel,
  formatColourSampleLabel,
  type ColourPanelHandle,
  type ColourParamKey,
  type ColourProTab,
} from './panels/colour-panel.ts';
import { createCropPanel, type CropPanelHandle } from './panels/crop-panel.ts';
import { createEffectsPanel, isEffectsModified, type EffectsPanelHandle } from './panels/effects-panel.ts';
import {
  createCircularRadialMask,
  createFixPanel,
  formatSpotPillLabel,
  isFixModified,
  type FixPanelHandle,
  type FixPanelState,
} from './panels/fix-panel.ts';
import type { HealPanelState } from './panels/heal-panel.ts';
import { createLooksPanel, type LooksPanelHandle } from './panels/looks-panel.ts';
import { createPhotoCanvas, type ColorSampleMarker } from './photo-canvas.ts';
import { openThemeShowcaseModal } from './themes.ts';
import { createToolbarNav } from './toolbar-nav.ts';

export interface EditorCallbacks {
  photo: PhotoRecord;
  getLibrary: () => PhotoRecord[];
  getUserLooks: () => FilmLook[];
  getFavouriteLookIds: () => string[];
  hasCopiedEdits: () => boolean;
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

export function mountEditorView(
  container: HTMLElement,
  cb: EditorCallbacks,
): { dispose: () => void } {
  const photo = cb.photo;
  let history: HistoryState = hydrateHistory(photo.history, photo.edits, photo.width, photo.height);
  let workingEdits: EditState = cloneEditState(getPresentState(history));

  const desktopMq = typeof window !== 'undefined' ? window.matchMedia('(min-width: 1024px)') : null;
  let isDesktop = desktopMq?.matches ?? false;
  let activeTab: EditorTab = isDesktop ? 'fix' : 'film';

  let splitCompare = false;
  let showHistogram = false;
  let padModes = { film: false, effects: false, fix: false, colour: false };
  let pendingEffectsPro = false;
  let pendingColourPro: ColourProTab | null = null;
  let fixState: FixPanelState = {
    mode: 'whole',
    expanded: false,
    padMode: false,
    wholeProTab: 'tone',
    selectedMaskId: workingEdits.masks[0]?.id ?? null,
    showMaskOverlay: false,
    activeParamKey: 'light',
    autoAppliedSnapshot: null,
  };
  let healState: HealPanelState = { brushSize: 32, feather: 55 };
  let colourActiveBand: HslChannelId = 'orange';
  let colourActiveParam: ColourParamKey = 'sat';
  let colorMarkerPos: { x: number; y: number; hex: string } | null = null;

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
      <button type="button" class="oms-export-pill" data-tb="export">Share</button>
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
      workingEdits = { ...workingEdits, masks: [...workingEdits.masks, m] };
      fixState = { ...fixState, mode: 'spot', selectedMaskId: m.id, showMaskOverlay: false };
      commitEdits(`Added ${m.name}`, workingEdits);
      if (activeTab === 'fix') renderToolPanel();
      syncStageFlags();
      renderStage(false);
    },
    onSelectMask: (maskId) => {
      fixState = { ...fixState, mode: 'spot', selectedMaskId: maskId };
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

  const toolbarNav = createToolbarNav(
    activeTab,
    (tab) => {
      if (isDesktop && tab === 'film') return;
      if (activeTab === tab) return;
      activeTab = tab;
      fixState = { ...fixState, expanded: false };
      pendingEffectsPro = false;
      pendingColourPro = null;
      if (tab !== 'colour') colorMarkerPos = null;
      toolbarNav.setActive(tab);
      renderToolPanel();
      syncStageFlags();
      renderStage(false);
    },
    { desktopExcludeFilm: true },
  );

  // Desktop order: top Film grid -> nav bar -> tool panel.
  // Mobile order: tool panel -> nav bar (handled cleanly by CSS flex order / append).
  dock.append(desktopFilmHost, panelHost, toolbarNav.el);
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
    getPadMode: () => padModes.film,
    onTogglePadMode: () => {
      padModes.film = !padModes.film;
      desktopLooksHandle?.syncSelection();
      mobileLooksHandle?.syncSelection();
    },
    variant,
    onSelectLook: (look: FilmLook) => {
      const next: EditState = {
        ...workingEdits,
        lookId: look.id,
        lookStrength: look.id === 'original' ? 100 : (workingEdits.lookId === 'original' ? 100 : workingEdits.lookStrength),
      };
      if (look.recipeEdits) {
        Object.assign(next, cloneEditState({ ...createDefaultEditState(photo.width, photo.height), ...look.recipeEdits }));
        next.lookId = look.id;
        next.crop = workingEdits.crop;
      } else if (look.chemistry) {
        if (look.defaultHalation !== undefined && workingEdits.halation === 0) next.halation = look.defaultHalation;
        if (look.defaultGrain !== undefined && workingEdits.grain === 0) next.grain = look.defaultGrain;
        if (look.defaultBloom !== undefined && workingEdits.bloom === 0) next.bloom = look.defaultBloom;
      }
      commitEdits(look.id === 'original' ? 'Original' : look.shortName, next);
      desktopLooksHandle?.syncSelection();
      mobileLooksHandle?.syncSelection();
      effectsHandle?.syncValues();
      renderStage(false);
    },
    onStrengthInput: (val: number) => {
      workingEdits = { ...workingEdits, lookStrength: val };
      renderStage(false);
    },
    onStrengthCommit: (look: FilmLook, val: number) => {
      workingEdits = { ...workingEdits, lookStrength: val };
      commitEdits(`${look.shortName} ${(val / 10).toFixed(1)}`, workingEdits);
      desktopLooksHandle?.syncSelection();
      mobileLooksHandle?.syncSelection();
    },
    onDreamyInput: (val: number) => {
      workingEdits = { ...workingEdits, halation: Math.round(val), bloom: Math.round(val * 0.65) };
      effectsHandle?.syncValues();
      renderStage(false);
    },
    onDreamyCommit: (val: number) => {
      workingEdits = { ...workingEdits, halation: Math.round(val), bloom: Math.round(val * 0.65) };
      commitEdits(`Dreamy ${(val / 10).toFixed(1)}`, workingEdits);
      effectsHandle?.syncValues();
      desktopLooksHandle?.syncSelection();
      mobileLooksHandle?.syncSelection();
    },
    onPadCommit: (look: FilmLook, strength: number, dreamy: number) => {
      workingEdits = {
        ...workingEdits,
        lookStrength: strength,
        halation: Math.round(dreamy),
        bloom: Math.round(dreamy * 0.65),
      };
      commitEdits(`${look.shortName} ${(strength / 10).toFixed(1)}`, workingEdits);
      effectsHandle?.syncValues();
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
      return;
    }
    desktopFilmHost.hidden = false;
    desktopLooksHandle = createLooksPanel(buildLooksCallbacks('desktop'));
    desktopFilmHost.appendChild(desktopLooksHandle.el);
  };

  let stageRaf = 0;
  let stageCoarsePending = true;

  const renderStageNow = async (coarseHsl = false) => {
    const isFixTab = activeTab === 'fix';
    const isHealSub = isFixTab && fixState.mode === 'whole' && fixState.expanded && fixState.wholeProTab === 'heal';
    const isSpotMode = isFixTab && fixState.mode === 'spot';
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
      colour: isHslModified(workingEdits) || isWheelsModified(workingEdits.wheels),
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
    const nextMasks = workingEdits.masks.filter((m) => m.id !== targetId);
    workingEdits = { ...workingEdits, masks: nextMasks };
    if (nextMasks.length === 0) {
      fixState = { ...fixState, mode: 'whole', selectedMaskId: null, showMaskOverlay: false, expanded: false };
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
  };

  const renderToolPanel = () => {
    disposeToolPanel();
    syncChrome();
    root.dataset.activeTab = activeTab;

    if (activeTab === 'film') {
      mobileLooksHandle = createLooksPanel(buildLooksCallbacks('mobile'));
      panelHost.appendChild(mobileLooksHandle.el);
      return;
    }

    if (activeTab === 'effects') {
      const openPro = pendingEffectsPro;
      pendingEffectsPro = false;
      effectsHandle = createEffectsPanel({
        getEdits: () => workingEdits,
        getPadMode: () => padModes.effects,
        initialProMode: openPro,
        onTogglePadMode: () => {
          padModes.effects = !padModes.effects;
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
      fixHandle = createFixPanel({
        getEdits: () => workingEdits,
        getState: () => fixState,
        getHealState: () => healState,
        getOrientedDims,
        getWorkSource: () => workSource,
        getLumaHistogram: () => photoCanvas.getLumaHistogram(),
        onStateChange: (next, rerender) => {
          fixState = { ...fixState, ...next };
          padModes.fix = fixState.padMode;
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
      const openPro = pendingColourPro;
      pendingColourPro = null;
      colourHandle = createColourPanel({
        getEdits: () => workingEdits,
        getHistogram: () => photoCanvas.getHueHistogram(),
        getActiveBand: () => colourActiveBand,
        getActiveParam: () => colourActiveParam,
        getPadMode: () => padModes.colour,
        initialProMode: openPro,
        onTogglePadMode: () => {
          padModes.colour = !padModes.colour;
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

  // Top bar actions
  topBar.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-tb]');
    if (!btn) return;
    const act = btn.dataset.tb;
    if (act === 'back') {
      clearTimeout(saveTimer);
      if (JSON.stringify(workingEdits) !== JSON.stringify(getPresentState(history))) {
        history = pushHistory(history, workingEdits, 'Edits');
      }
      const editsSnap = cloneEditState(workingEdits);
      const histSnap = cloneHistory(history);
      photo.edits = editsSnap;
      photo.history = histSnap;
      void cb.onSaveEdits(photo.id, editsSnap, histSnap).finally(() => cb.onBack());
      return;
    }
    if (act === 'undo') applyUndo();
    else if (act === 'redo') applyRedo();
    else if (act === 'split') {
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
          pendingEffectsPro = false;
          pendingColourPro = null;
          if (tool === 'curves' || tool === 'heal' || tool === 'tone') {
            activeTab = 'fix';
            colorMarkerPos = null;
            fixState = { ...fixState, mode: 'whole', expanded: true, padMode: false, wholeProTab: tool };
          } else if (tool === 'wheels') {
            activeTab = 'colour';
            fixState = { ...fixState, expanded: false };
            pendingColourPro = 'wheels';
          } else if (tool === 'lab') {
            activeTab = 'effects';
            colorMarkerPos = null;
            fixState = { ...fixState, expanded: false };
            pendingEffectsPro = true;
          }
          renderToolPanel();
          syncStageFlags();
          renderStage(false);
        },
        onImportPreset: () => presetInput.click(),
        onOpenColorCopy: () => {
          openColorCopyModal(
            photo.id,
            cb.getLibrary(),
            workingEdits.colorCopy,
            (grade) => {
              workingEdits = { ...workingEdits, colorCopy: grade };
              commitEdits(grade.active ? `Color Match: ${grade.sourceName}` : 'Cleared Color Match', workingEdits);
              syncAllAfterEdit();
              renderStage(false);
              cb.onNotify(grade.active ? 'Matched color signature' : 'Cleared Color Match');
            },
          );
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
          pendingEffectsPro = false;
          pendingColourPro = null;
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
    } else if (act === 'export') {
      const dims = photoCanvas.getOutputDimensions();
      openExportSheet(
        dims.width || photo.width,
        dims.height || photo.height,
        async (opts: ExportOptions) => {
          if (!fullSource) throw new Error('Photo still loading');
          const res = await engine.exportToBlob(fullSource, workingEdits, cb.getUserLooks(), opts);
          const ext = opts.format === 'image/png' ? 'png' : opts.format === 'image/webp' ? 'webp' : 'jpg';
          const filename = `${photo.name.replace(/[^a-zA-Z0-9._-]+/g, '_')}.${ext}`;
          const url = URL.createObjectURL(res.blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = filename;
          document.body.appendChild(a);
          a.click();
          a.remove();
          window.setTimeout(() => URL.revokeObjectURL(url), 4000);
          await cb.onMarkExported(photo.id);
          cb.onNotify(`Saved ${filename} (${res.width}×${res.height})`);
          return res;
        },
      );
    }
  });

  // Responsive desktop <-> mobile layout switch
  const onMediaChange = (e: MediaQueryListEvent) => {
    isDesktop = e.matches;
    if (isDesktop && activeTab === 'film') {
      activeTab = 'fix';
    }
    mountDesktopFilm();
    renderToolPanel();
    renderStage(false);
  };
  desktopMq?.addEventListener('change', onMediaChange);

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
      document.querySelector('.oms-modal-ov')?.remove();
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
      const decoded = await decodeBlobToDisplay(blob, photo.name);
      if (disposed) return;
      fullSource = decoded.image;
      workSource = downscaleToWorkingCanvas(decoded.image, 1600);
      photoCanvas.setSource(workSource);
      renderStage(false);
      (desktopLooksHandle as LooksPanelHandle | null)?.hydrateThumbs();
      (mobileLooksHandle as LooksPanelHandle | null)?.hydrateThumbs();
    } catch (err) {
      if (!disposed) cb.onNotify(err instanceof Error ? err.message : 'Failed to load photo');
    }
  })();

  mountDesktopFilm();
  renderToolPanel();
  syncChromeInsets();

  return {
    dispose() {
      disposed = true;
      clearTimeout(saveTimer);
      clearTimeout(historyPillTimer);
      if (stageRaf) cancelAnimationFrame(stageRaf);
      chromeRo?.disconnect();
      desktopMq?.removeEventListener('change', onMediaChange);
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
