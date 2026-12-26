import { decodeBlobToDisplay, downscaleToWorkingCanvas } from '../engine/decoder.ts';
import {
  HSL_CHANNELS,
  cloneEditState,
  cloneHistory,
  createDefaultEditState,
  getPresentState,
  hueToNearestChannel,
  hydrateHistory,
  isCropModified,
  jumpHistory,
  pushHistory,
  redoHistory,
  undoHistory,
  type HistoryState,
} from '../engine/edit-math.ts';
import { GpuEditEngine } from '../engine/gpu-pipeline.ts';
import { getPhotoOriginalBlob } from '../engine/library-store.ts';
import { parseCubeLut, parseXmpPreset, lut33ToBytes } from '../engine/lut-store.ts';
import type { AdjustGroupId, EditorTab, EditState, FilmLook, HslChannelId, PhotoRecord } from '../engine/types.ts';
import { ICONS } from './icons.ts';
import { openColorCopyModal } from './modals/color-copy-modal.ts';
import { openExportSheet, type ExportOptions } from './modals/export-sheet.ts';
import { openHistorySheet } from './modals/history-sheet.ts';
import { openMoreSheet } from './modals/more-sheet.ts';
import {
  COLOR_PARAMS,
  createAdjustRootPanel,
  createSimpleParamSheet,
  DETAIL_PARAMS,
  isAdjustGroupModified,
  LIGHT_PARAMS,
} from './panels/adjust-panel.ts';
import { createCropPanel } from './panels/crop-panel.ts';
import { createCurvesPanel } from './panels/curves-panel.ts';
import { createFilmLabPanel } from './panels/film-lab-panel.ts';
import { createHealPanel, type HealPanelState } from './panels/heal-panel.ts';
import { createHslPanel } from './panels/hsl-panel.ts';
import { createLooksPanel, createLookStrengthSheet } from './panels/looks-panel.ts';
import { createMasksPanel, type MasksPanelState } from './panels/masks-panel.ts';
import { createWheelsPanel } from './panels/wheels-panel.ts';
import { createPhotoCanvas } from './photo-canvas.ts';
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

type SubSheetState =
  | { kind: 'none' }
  | { kind: 'strength'; look: FilmLook }
  | { kind: 'crop' }
  | { kind: 'adjust'; group: AdjustGroupId };

export function mountEditorView(
  container: HTMLElement,
  cb: EditorCallbacks,
): { dispose: () => void } {
  const photo = cb.photo;
  let history: HistoryState = hydrateHistory(photo.history, photo.edits, photo.width, photo.height);
  let workingEdits: EditState = cloneEditState(getPresentState(history));
  let snapshotBeforeSub: EditState | null = null;

  let activeTab: EditorTab = 'looks';
  let subSheet: SubSheetState = { kind: 'none' };
  let splitCompare = false;
  let showHistogram = false;
  let isPickingColor = false;
  let maskState: MasksPanelState = { selectedMaskId: null, showOverlay: false };
  let healState: HealPanelState = { brushSize: 32, feather: 55 };

  let fullSource: HTMLCanvasElement | ImageBitmap | null = null;
  let workSource: HTMLCanvasElement | null = null;
  let hslHandle: { syncFromSample: (bandId: HslChannelId) => void } | null = null;
  let healHandle: { refreshCount: () => void } | null = null;
  let looksHandle: { hydrateThumbs: () => void; refresh: () => void; syncSelection: () => void; dispose: () => void } | null = null;
  let disposeCurrentPanel: (() => void) | null = null;
  let saveTimer = 0;

  const engine = new GpuEditEngine();

  const root = document.createElement('div');
  root.className = 'oms-editor';

  // Root Top Bar (hidden on mobile during focused sub-sheet; always visible on desktop)
  const topBar = document.createElement('div');
  topBar.className = 'oms-topbar oms-fade-on-scrub';
  topBar.innerHTML = `
    <div class="oms-topbar-l">
      <button type="button" class="oms-back-btn" data-tb="back" aria-label="Back to Gallery">${ICONS.back}<span class="oms-back-lbl">Gallery</span></button>
    </div>
    <div class="oms-topbar-c">
      <button type="button" class="oms-top-ic" data-tb="undo" aria-label="Undo">${ICONS.undo}</button>
      <button type="button" class="oms-top-ic" data-tb="redo" aria-label="Redo">${ICONS.redo}</button>
      <button type="button" class="oms-top-ic" data-tb="split" aria-label="Split compare">${ICONS.split}</button>
      <button type="button" class="oms-top-ic" data-tb="hist" aria-label="Toggle histogram">${ICONS.histogram}</button>
      <button type="button" class="oms-top-ic" data-tb="more" aria-label="More options">${ICONS.more}</button>
    </div>
    <div class="oms-topbar-r">
      <button type="button" class="oms-export-pill" data-tb="export">Export</button>
    </div>`;

  // Workspace (Desktop: stage left + 360px inspector right; Mobile: stacked)
  const workspace = document.createElement('div');
  workspace.className = 'oms-workspace';

  const stageCol = document.createElement('div');
  stageCol.className = 'oms-stage-col';

  // Floating glass pills for Focused Sub-Sheet mode
  const floatLeft = document.createElement('div');
  floatLeft.className = 'oms-float-corner is-left oms-fade-on-scrub';
  floatLeft.hidden = true;
  floatLeft.innerHTML = `
    <button type="button" class="oms-glass-float" data-fl="undo" aria-label="Undo">${ICONS.undo}</button>
    <button type="button" class="oms-glass-float" data-fl="redo" aria-label="Redo" hidden>${ICONS.redo}</button>`;

  const floatRight = document.createElement('div');
  floatRight.className = 'oms-float-corner is-right oms-fade-on-scrub';
  floatRight.hidden = true;
  floatRight.innerHTML = `<button type="button" class="oms-glass-float" data-fl="split" aria-label="Split compare">${ICONS.split}</button>`;

  const photoCanvas = createPhotoCanvas(engine, {
    getEdits: () => workingEdits,
    getUserLooks: cb.getUserLooks,
    onCropRectChange: (rect) => {
      workingEdits = { ...workingEdits, crop: { ...workingEdits.crop, rect } };
      void renderStage(false);
    },
    onUpdateMask: (id, patch, commit) => {
      workingEdits = {
        ...workingEdits,
        masks: workingEdits.masks.map((m) => (m.id === id ? { ...m, ...patch } : m)),
      };
      if (commit) scheduleSave();
      void renderStage(!commit);
    },
    onAddHealSpot: (spot) => {
      workingEdits = { ...workingEdits, healSpots: [...workingEdits.healSpots, spot] };
      healHandle?.refreshCount();
      void renderStage(false);
      scheduleSave();
    },
    onPickColor: (sample) => {
      isPickingColor = false;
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
      hslHandle?.syncFromSample(bandId);
      void renderStage(false);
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

  stageCol.append(photoCanvas.el, floatLeft, floatRight, historyPill);

  // Right Inspector (Desktop) / Bottom Dock (Mobile)
  const dock = document.createElement('div');
  dock.className = 'oms-dock oms-dock-scrub-clear';

  const panelHost = document.createElement('div');
  panelHost.className = 'oms-panel-host';

  const toolbarNav = createToolbarNav(activeTab, (tab) => {
    if (tab === 'crop') {
      openSubSheet({ kind: 'crop' });
      return;
    }
    const needRerender = subSheet.kind !== 'none' || isPickingColor;
    if (subSheet.kind !== 'none') photoCanvas.clearOverlays();
    subSheet = { kind: 'none' };
    snapshotBeforeSub = null;
    isPickingColor = false;
    activeTab = tab;
    toolbarNav.setActive(tab);
    renderDock();
    if (needRerender) void renderStage(false);
  });

  dock.append(panelHost, toolbarNav.el);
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
    if (subSheet.kind === 'none' && activeTab === 'looks') {
      if (looksHandle) looksHandle.refresh();
      else renderDock();
    }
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

  const scheduleSave = () => {
    clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => {
      const editsSnap = cloneEditState(workingEdits);
      const histSnap = cloneHistory(history);
      photo.edits = editsSnap;
      photo.history = histSnap;
      void cb.onSaveEdits(photo.id, editsSnap, histSnap);
    }, 220);
  };

  const commitEdits = (label: string, next: EditState = workingEdits) => {
    workingEdits = cloneEditState(next);
    history = pushHistory(history, workingEdits, label);
    syncChrome();
    scheduleSave();
  };

  let stageRaf = 0;
  let stageCoarsePending = true;

  const renderStageNow = async (coarseHsl = false) => {
    await photoCanvas.render({
      isCropMode: subSheet.kind === 'crop',
      showOriginal: false,
      splitCompare,
      showHistogram,
      isMaskMode: subSheet.kind === 'adjust' && subSheet.group === 'masks',
      selectedMaskId: maskState.selectedMaskId,
      showMaskOverlay: maskState.showOverlay,
      isRetouchMode: subSheet.kind === 'adjust' && subSheet.group === 'retouch',
      isPickingColor,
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

  const syncTabIndicators = () => {
    const adjustMod = (['light', 'curves', 'color', 'hsl', 'wheels', 'detail', 'masks', 'retouch'] as const).some((g) =>
      isAdjustGroupModified(g, workingEdits),
    );
    const filmMod =
      workingEdits.printMedium !== 'auto' ||
      Boolean(
        workingEdits.pushPull ||
          workingEdits.filmDensity ||
          workingEdits.filmCompression ||
          workingEdits.halation ||
          workingEdits.bloom ||
          workingEdits.grain ||
          Math.abs(workingEdits.grainSize - 1.5) > 0.05 ||
          workingEdits.fade ||
          workingEdits.vignette ||
          workingEdits.lightLeak,
      );
    toolbarNav.setModified({
      looks: workingEdits.lookId !== 'original',
      adjust: adjustMod,
      film: filmMod,
      crop: isCropModified(workingEdits),
    });
  };

  const syncChrome = () => {
    const isSub = subSheet.kind !== 'none';
    const isCrop = subSheet.kind === 'crop';
    const canUndo = history.index > 0;
    const canRedo = history.index < history.entries.length - 1;
    root.classList.toggle('is-subsheet', isSub);

    const undoBtn = topBar.querySelector<HTMLButtonElement>('[data-tb="undo"]');
    const redoBtn = topBar.querySelector<HTMLButtonElement>('[data-tb="redo"]');
    const splitBtn = topBar.querySelector<HTMLButtonElement>('[data-tb="split"]');
    const histBtn = topBar.querySelector<HTMLButtonElement>('[data-tb="hist"]');
    if (undoBtn) undoBtn.disabled = !canUndo;
    if (redoBtn) redoBtn.disabled = !canRedo;
    if (splitBtn) splitBtn.disabled = isCrop;
    splitBtn?.classList.toggle('is-on', splitCompare && !isCrop);
    histBtn?.classList.toggle('is-on', showHistogram);

    // Floating pills only visible on mobile sub-sheets (CSS hides .oms-float-corner >= 1024px)
    floatLeft.hidden = !isSub;
    floatRight.hidden = !isSub || isCrop;
    const flUndo = floatLeft.querySelector<HTMLButtonElement>('[data-fl="undo"]');
    const flRedo = floatLeft.querySelector<HTMLButtonElement>('[data-fl="redo"]');
    const flSplit = floatRight.querySelector<HTMLButtonElement>('[data-fl="split"]');
    if (flUndo) flUndo.disabled = !canUndo;
    if (flRedo) flRedo.hidden = !canRedo;
    flSplit?.classList.toggle('is-on', splitCompare);
    syncTabIndicators();
  };

  const openSubSheet = (next: SubSheetState) => {
    snapshotBeforeSub = cloneEditState(workingEdits);
    isPickingColor = false;
    subSheet = next;
    renderDock();
    void renderStage(false);
  };

  const cancelSubSheet = () => {
    if (snapshotBeforeSub) {
      workingEdits = cloneEditState(snapshotBeforeSub);
    }
    snapshotBeforeSub = null;
    isPickingColor = false;
    const keepMaskId =
      maskState.selectedMaskId && workingEdits.masks.some((m) => m.id === maskState.selectedMaskId)
        ? maskState.selectedMaskId
        : (workingEdits.masks[0]?.id ?? null);
    maskState = { selectedMaskId: keepMaskId, showOverlay: false };
    subSheet = { kind: 'none' };
    photoCanvas.clearOverlays();
    renderDock();
    void renderStage(false);
  };

  const doneSubSheet = (label: string) => {
    snapshotBeforeSub = null;
    isPickingColor = false;
    maskState = { ...maskState, showOverlay: false };
    subSheet = { kind: 'none' };
    photoCanvas.clearOverlays();
    commitEdits(label, workingEdits);
    renderDock();
    void renderStage(false);
  };

  const syncDockAfterEdit = () => {
    if (subSheet.kind === 'none' && activeTab === 'looks' && looksHandle) {
      syncChrome();
      looksHandle.syncSelection();
    } else {
      renderDock();
    }
  };

  const applyUndo = () => {
    if (history.index <= 0) return;
    const undoneLabel = history.entries[history.index].label;
    history = undoHistory(history);
    workingEdits = cloneEditState(getPresentState(history));
    syncDockAfterEdit();
    void renderStage(false);
    scheduleSave();
    showHistoryPill('undo', undoneLabel);
  };

  const applyRedo = () => {
    if (history.index >= history.entries.length - 1) return;
    history = redoHistory(history);
    const redoneLabel = history.entries[history.index].label;
    workingEdits = cloneEditState(getPresentState(history));
    syncDockAfterEdit();
    void renderStage(false);
    scheduleSave();
    showHistoryPill('redo', redoneLabel);
  };

  const renderDock = () => {
    try {
    disposeCurrentPanel?.();
    disposeCurrentPanel = null;
    panelHost.innerHTML = '';
    hslHandle = null;
    healHandle = null;
    looksHandle = null;
    syncChrome();

    // Exclusive focused sub-sheet mount — ZERO sibling panels exist in DOM!
    if (subSheet.kind === 'strength') {
      const look = subSheet.look;
      panelHost.appendChild(
        createLookStrengthSheet(
          look,
          () => workingEdits.lookStrength,
          () => cb.getFavouriteLookIds().includes(look.id),
          (val) => {
            workingEdits = { ...workingEdits, lookStrength: val };
            void renderStage(false);
          },
          () => cb.onToggleFavouriteLook(look.id),
          look.isUser
            ? (id) => {
                cb.onDeleteUserLook(id);
                if (workingEdits.lookId === id) {
                  workingEdits = { ...workingEdits, lookId: 'original', lookStrength: 100 };
                  commitEdits('Removed custom look', workingEdits);
                }
                cb.onNotify('Removed custom look');
              }
            : undefined,
          cancelSubSheet,
          () => doneSubSheet(`${look.shortName} ${Math.round(workingEdits.lookStrength)}%`),
        ),
      );
      return;
    }

    if (subSheet.kind === 'crop') {
      panelHost.appendChild(
        createCropPanel(
          workSource?.width || photo.width,
          workSource?.height || photo.height,
          () => workingEdits,
          (nextCrop) => {
            workingEdits = { ...workingEdits, crop: nextCrop };
            void renderStage(false);
          },
          cancelSubSheet,
          () => doneSubSheet('Crop'),
        ),
      );
      return;
    }

    if (subSheet.kind === 'adjust') {
      const g = subSheet.group;
      if (g === 'light' || g === 'color' || g === 'detail') {
        const spec = g === 'light' ? LIGHT_PARAMS : g === 'color' ? COLOR_PARAMS : DETAIL_PARAMS;
        const title = g === 'light' ? 'Light' : g === 'color' ? 'Color' : 'Detail';
        panelHost.appendChild(
          createSimpleParamSheet(
            title,
            spec,
            () => workingEdits,
            (patch) => {
              workingEdits = { ...workingEdits, ...patch };
              void renderStage(false);
            },
            cancelSubSheet,
            () => doneSubSheet(title),
          ),
        );
      } else if (g === 'curves') {
        panelHost.appendChild(
          createCurvesPanel(
            () => workingEdits,
            (curves) => {
              workingEdits = { ...workingEdits, curves };
              void renderStage(false);
            },
            cancelSubSheet,
            () => doneSubSheet('Curves'),
          ),
        );
      } else if (g === 'hsl') {
        const hsl = createHslPanel(
          () => workingEdits,
          () => photoCanvas.getHueHistogram(),
          () => isPickingColor,
          () => {
            isPickingColor = !isPickingColor;
            void renderStage(false);
          },
          (patch, coarse) => {
            workingEdits = { ...workingEdits, ...patch };
            void renderStage(!!coarse);
          },
          cancelSubSheet,
          () => doneSubSheet('HSL'),
        );
        hslHandle = hsl;
        panelHost.appendChild(hsl.el);
      } else if (g === 'wheels') {
        panelHost.appendChild(
          createWheelsPanel(
            () => workingEdits,
            (wheels) => {
              workingEdits = { ...workingEdits, wheels };
              void renderStage(false);
            },
            cancelSubSheet,
            () => doneSubSheet('Wheels'),
          ),
        );
      } else if (g === 'masks') {
        panelHost.appendChild(
          createMasksPanel(
            () => workingEdits,
            maskState,
            (next) => {
              maskState = next;
              void renderStage(false);
            },
            (masks) => {
              workingEdits = { ...workingEdits, masks };
              void renderStage(false);
            },
            cancelSubSheet,
            () => doneSubSheet('Masks'),
          ),
        );
      } else if (g === 'retouch') {
        const heal = createHealPanel(
          () => workingEdits,
          healState,
          (next) => {
            healState = next;
          },
          (healSpots) => {
            workingEdits = { ...workingEdits, healSpots };
            void renderStage(false);
          },
          cancelSubSheet,
          () => doneSubSheet('Spot Heal'),
        );
        healHandle = heal;
        panelHost.appendChild(heal.el);
      }
      return;
    }

    // Root tab panels
    toolbarNav.setActive(activeTab);
    if (activeTab === 'looks') {
      const looks = createLooksPanel({
        getEdits: () => workingEdits,
        getUserLooks: cb.getUserLooks,
        getFavouriteLookIds: cb.getFavouriteLookIds,
        getThumbSource: () => workSource,
        getScrollRoot: () => panelHost,
        onSelectLook: (look) => {
          const patch: Partial<EditState> = {
            lookId: look.id,
            lookStrength: look.id === 'original' ? 100 : 85,
          };
          if (look.recipeEdits) {
            Object.assign(patch, look.recipeEdits);
          }
          workingEdits = { ...workingEdits, ...patch };
          commitEdits(`Look: ${look.shortName}`, workingEdits);
          void renderStage(false);
        },
        onOpenStrength: (look) => openSubSheet({ kind: 'strength', look }),
        onImportPreset: () => presetInput.click(),
        onSaveRecipe: (name) => {
          const look: FilmLook = {
            id: `user-rec-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name,
            shortName: name.length > 14 ? name.slice(0, 12).trim() + '…' : name,
            category: 'custom',
            stockSpec: 'Recipe',
            description: 'Custom saved look recipe.',
            isUser: true,
            recipeEdits: cloneEditState(workingEdits),
          };
          cb.onSaveUserLook(look);
          cb.onNotify(`Saved custom look "${name}"`);
        },
        onToggleFavouriteLook: cb.onToggleFavouriteLook,
      });
      looksHandle = looks;
      disposeCurrentPanel = looks.dispose;
      panelHost.appendChild(looks.el);
    } else if (activeTab === 'adjust') {
      panelHost.appendChild(
        createAdjustRootPanel(
          () => workingEdits,
          (group) => {
            snapshotBeforeSub = cloneEditState(workingEdits);
            if (group === 'masks' && workingEdits.masks.length === 0) {
              const first = {
                id: `mask-${Date.now()}`,
                name: 'Radial 1',
                type: 'radial' as const,
                enabled: true,
                inverted: false,
                x: 0.5,
                y: 0.5,
                radiusX: 0.34,
                radiusY: 0.34,
                angle: 0,
                feather: 65,
                brushSize: 38,
                exposure: 0.35,
                contrast: 0,
                temperature: 0,
                saturation: 0,
              };
              workingEdits = { ...workingEdits, masks: [first] };
              maskState = { selectedMaskId: first.id, showOverlay: false };
            } else if (group === 'masks' && !maskState.selectedMaskId && workingEdits.masks.length > 0) {
              maskState = { ...maskState, selectedMaskId: workingEdits.masks[0].id };
            }
            isPickingColor = false;
            subSheet = { kind: 'adjust', group };
            renderDock();
            void renderStage(false);
          },
        ),
      );
    } else if (activeTab === 'film') {
      panelHost.appendChild(
        createFilmLabPanel(
          () => workingEdits,
          (patch, label) => {
            workingEdits = { ...workingEdits, ...patch };
            syncTabIndicators();
            void renderStage(false);
            if (label) commitEdits(label, workingEdits);
            else scheduleSave();
          },
          () => {
            workingEdits = {
              ...workingEdits,
              printMedium: 'auto',
              filmFormat: '35mm',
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
            };
            commitEdits('Reset Film Lab', workingEdits);
            void renderStage(false);
          },
        ),
      );
    }
    } finally {
      syncChromeInsets();
    }
  };

  const openMore = () => {
    const outDims = photoCanvas.getOutputDimensions();
    openMoreSheet({
      photo: { ...photo, edits: workingEdits },
      dims: outDims.width ? outDims : { width: photo.width, height: photo.height },
      hasCopiedEdits: cb.hasCopiedEdits(),
      historyCount: history.entries.length - 1,
      onToggleFavourite: async () => {
        await cb.onToggleFavouritePhoto(photo.id);
        photo.favourite = !photo.favourite;
      },
      onOpenStyles: () => openThemeShowcaseModal(),
      onImportPreset: () => presetInput.click(),
      onOpenColorCopy: () =>
        openColorCopyModal(photo.id, cb.getLibrary(), workingEdits.colorCopy, (grade) => {
          workingEdits = { ...workingEdits, colorCopy: grade };
          commitEdits(grade.active ? `Color Match: ${grade.sourceName}` : 'Clear Color Match', workingEdits);
          void renderStage(false);
        }),
      onOpenHistory: () =>
        openHistorySheet(
          history,
          (idx) => {
            history = jumpHistory(history, idx);
            workingEdits = cloneEditState(getPresentState(history));
            syncDockAfterEdit();
            void renderStage(false);
            scheduleSave();
          },
          applyUndo,
          applyRedo,
        ),
      onCopyEdits: () => {
        cb.onCopyEdits(cloneEditState(workingEdits));
        cb.onNotify('Copied edits');
      },
      onPasteEdits: () => {
        const pasted = cb.onPasteEdits();
        if (!pasted) return;
        const next = cloneEditState(pasted);
        next.crop = cloneEditState(workingEdits).crop;
        workingEdits = next;
        commitEdits('Paste edits', workingEdits);
        syncDockAfterEdit();
        void renderStage(false);
        cb.onNotify('Pasted edits');
      },
      onResetAll: () => {
        workingEdits = createDefaultEditState(photo.width, photo.height);
        commitEdits('Reset all edits', workingEdits);
        syncDockAfterEdit();
        void renderStage(false);
        cb.onNotify('Reset all edits');
      },
      onExportBackup: () => void cb.onExportBackup(),
      onRestoreBackup: () => backupInput.click(),
    });
  };

  const openExport = () => {
    const outDims = photoCanvas.getOutputDimensions();
    openExportSheet(
      outDims.width || photo.width,
      outDims.height || photo.height,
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
  };

  topBar.addEventListener('click', (e) => {
    const act = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-tb]')?.dataset.tb;
    if (!act) return;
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
    } else if (act === 'undo') applyUndo();
    else if (act === 'redo') applyRedo();
    else if (act === 'split') {
      splitCompare = !splitCompare;
      syncChrome();
      void renderStage(false);
    } else if (act === 'hist') {
      showHistogram = !showHistogram;
      syncChrome();
      void renderStage(false);
    } else if (act === 'more') openMore();
    else if (act === 'export') openExport();
  });

  floatLeft.addEventListener('click', (e) => {
    const act = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-fl]')?.dataset.fl;
    if (act === 'undo') applyUndo();
    else if (act === 'redo') applyRedo();
  });
  floatRight.addEventListener('click', () => {
    splitCompare = !splitCompare;
    syncChrome();
    void renderStage(false);
  });

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) applyRedo();
      else applyUndo();
    } else if (mod && (e.key === '=' || e.key === '+')) {
      e.preventDefault();
      photoCanvas.zoomIn();
    } else if (mod && e.key === '-') {
      e.preventDefault();
      photoCanvas.zoomOut();
    } else if (mod && e.key === '0') {
      e.preventDefault();
      photoCanvas.resetZoom();
    } else if (e.key === '\\') {
      photoCanvas.setPeekOriginal(true);
    } else if (e.key === 'Escape') {
      const openModal = document.querySelector('.oms-modal-ov');
      if (openModal) openModal.remove();
      else if (subSheet.kind !== 'none') cancelSubSheet();
    }
  };
  const onKeyUp = (e: KeyboardEvent) => {
    if (e.key === '\\') photoCanvas.setPeekOriginal(false);
  };
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);

  // Initial load of photo blob & WebGL2 preview
  renderDock();
  requestAnimationFrame(syncChromeInsets);
  void (async () => {
    try {
      const blob = await getPhotoOriginalBlob(photo);
      const decoded = await decodeBlobToDisplay(blob, photo.name);
      fullSource = decoded.image;
      workSource = downscaleToWorkingCanvas(decoded.image, 2048);
      photoCanvas.setSource(workSource);
      const lh = looksHandle as { hydrateThumbs: () => void } | null;
      if (subSheet.kind === 'none' && activeTab === 'looks' && lh) {
        lh.hydrateThumbs();
      } else {
        renderDock();
      }
      await renderStageNow(false);
    } catch (err) {
      cb.onNotify(err instanceof Error ? err.message : 'Failed to open photo');
    }
  })();

  return {
    dispose() {
      chromeRo?.disconnect();
      disposeCurrentPanel?.();
      disposeCurrentPanel = null;
      if (stageRaf) {
        cancelAnimationFrame(stageRaf);
        stageRaf = 0;
      }
      clearTimeout(saveTimer);
      clearTimeout(historyPillTimer);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      photoCanvas.dispose();
      if (fullSource && 'close' in fullSource && typeof fullSource.close === 'function') {
        fullSource.close();
      }
    },
  };
}
