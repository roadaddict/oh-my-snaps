import '@fontsource/syne/latin-700.css';
import '@fontsource/syne/latin-800.css';
import '@fontsource/plus-jakarta-sans/latin-500.css';
import '@fontsource/plus-jakarta-sans/latin-600.css';
import '@fontsource/plus-jakarta-sans/latin-700.css';
import '@fontsource/plus-jakarta-sans/latin-800.css';
import '@fontsource/jetbrains-mono/latin-500.css';
import '@fontsource/jetbrains-mono/latin-600.css';
import '@fontsource/jetbrains-mono/latin-700.css';
import './styles/app.css';
import {
  deletePhotoPermanently,
  exportLibraryBackupZip,
  importPhotoFiles,
  initAndListPhotos,
  loadFavouriteLookIds,
  loadUserLooks,
  restoreLibraryBackupZip,
  saveFavouriteLookIds,
  savePhotoRecord,
  saveUserLooks,
  updatePhotoEdits,
} from './engine/library-store.ts';
import type { EditorTab, EditState, FilmLook, PhotoRecord } from './engine/types.ts';
import { createAppHistory, type AppRoute, type EditorSubRoute, type GalleryMode } from './ts/app-history.ts';
import { detectCapabilities } from './ts/capabilities.ts';
import { registerPwaServiceWorker } from './ts/pwa-register.ts';
import { dismissAllOverlays } from './ui/close-watcher.ts';
import { mountEditorView, type EditorViewHandle } from './ui/editor-view.ts';
import { mountGalleryView } from './ui/gallery-view.ts';
import { initTheme } from './ui/themes.ts';

initTheme();
registerPwaServiceWorker();

window.addEventListener('pagehide', () => {
  void editorHandle?.flushEdits();
  editorHandle?.dispose();
  editorHandle = null;
});

const appEl = document.getElementById('app')!;
const appHistory = createAppHistory();

let photos: PhotoRecord[] = [];
let userLooks: FilmLook[] = loadUserLooks();
let favLookIds: string[] = loadFavouriteLookIds();
let copiedEdits: EditState | null = null;
let editorHandle: EditorViewHandle | null = null;
let galleryHandle: { refresh: () => void; applyState: (mode: GalleryMode, selecting: boolean) => void } | null = null;
let pendingBackTransition = false;
let toastTimer = 0;

function showToast(msg: string): void {
  let el = document.querySelector<HTMLElement>('.oms-toast');
  if (!el) {
    el = document.createElement('div');
    el.className = 'oms-toast';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.classList.add('is-show');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el?.classList.remove('is-show'), 2200);
}

async function handleExportBackup(): Promise<void> {
  const zip = await exportLibraryBackupZip(photos);
  const url = URL.createObjectURL(zip);
  const a = document.createElement('a');
  a.href = url;
  a.download = `oh-my-snaps-backup-${new Date().toISOString().slice(0, 10)}.zip`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  showToast('Library backup exported');
}

async function handleRestoreBackup(file: File): Promise<void> {
  try {
    const count = await restoreLibraryBackupZip(file);
    photos = await initAndListPhotos();
    galleryHandle?.refresh();
    showToast(`Restored ${count} frame${count === 1 ? '' : 's'}`);
  } catch (err) {
    showToast(err instanceof Error ? err.message : 'Restore failed');
  }
}

function runViewTransition(update: () => void): void {
  const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown };
  const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (!reduced && typeof doc.startViewTransition === 'function') {
    try {
      doc.startViewTransition(update);
      return;
    } catch {
      // Fallback to direct DOM swap.
    }
  }
  update();
}

function defaultEditorTab(): EditorTab {
  return window.matchMedia('(min-width: 1024px)').matches ? 'fix' : 'film';
}

function applyPoppedRoute(route: AppRoute): void {
  dismissAllOverlays();
  if (route.view === 'gallery') {
    if (editorHandle) {
      void editorHandle.flushEdits();
      const useVt = pendingBackTransition;
      pendingBackTransition = false;
      if (useVt) runViewTransition(() => showGallery(route.mode, Boolean(route.selecting)));
      else showGallery(route.mode, Boolean(route.selecting));
    } else if (galleryHandle) {
      pendingBackTransition = false;
      galleryHandle.applyState(route.mode, Boolean(route.selecting));
    } else {
      pendingBackTransition = false;
      showGallery(route.mode, Boolean(route.selecting));
    }
    return;
  }

  pendingBackTransition = false;
  const exists = photos.some((p) => p.id === route.photoId && !p.trashedAt);
  if (!exists) {
    appHistory.replace({ view: 'gallery', mode: 'all', selecting: false });
    showGallery('all', false);
    return;
  }
  if (editorHandle && editorHandle.getPhotoId() === route.photoId) {
    editorHandle.applyRoute(route.tab, route.sub);
    return;
  }
  showEditor(route.photoId, route.tab, route.sub);
}

function showGallery(initialMode: GalleryMode = 'all', initialSelecting = false): void {
  editorHandle?.dispose();
  editorHandle = null;
  galleryHandle = mountGalleryView(appEl, {
    getPhotos: () => photos,
    initialMode,
    initialSelecting,
    onStateChange: (mode, selecting, opts) => {
      const target: AppRoute = { view: 'gallery', mode, selecting };
      if (opts?.preferBack && appHistory.backIfPrevious(target)) return;
      appHistory.push(target);
    },
    onOpenPhoto: (id) => {
      const tab = defaultEditorTab();
      appHistory.push({ view: 'editor', photoId: id, tab });
      runViewTransition(() => showEditor(id, tab));
    },
    onImportFiles: async (files) => {
      try {
        showToast(`Importing ${files.length} photo${files.length === 1 ? '' : 's'}…`);
        const added = await importPhotoFiles(files);
        photos = [...added, ...photos];
        galleryHandle?.refresh();
        if (added.length === 1) {
          const tab = defaultEditorTab();
          appHistory.push({ view: 'editor', photoId: added[0].id, tab });
          showEditor(added[0].id, tab);
        } else {
          showToast(`Added ${added.length} photos`);
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Import failed');
      }
    },
    onToggleFavourite: async (ids) => {
      for (const id of ids) {
        const p = photos.find((x) => x.id === id);
        if (p) {
          p.favourite = !p.favourite;
          await savePhotoRecord(p);
        }
      }
    },
    onMoveToTrash: async (ids) => {
      const now = Date.now();
      for (const id of ids) {
        const p = photos.find((x) => x.id === id);
        if (p) {
          p.trashedAt = now;
          await savePhotoRecord(p);
        }
      }
      showToast(`Moved ${ids.length} to Trash`);
    },
    onRestoreFromTrash: async (ids) => {
      for (const id of ids) {
        const p = photos.find((x) => x.id === id);
        if (p) {
          delete p.trashedAt;
          await savePhotoRecord(p);
        }
      }
      showToast(`Restored ${ids.length}`);
    },
    onDeletePermanently: async (ids) => {
      for (const id of ids) {
        await deletePhotoPermanently(id);
      }
      const set = new Set(ids);
      photos = photos.filter((p) => !set.has(p.id));
      showToast(`Deleted ${ids.length}`);
    },
    onEmptyTrash: async () => {
      const trashed = photos.filter((p) => p.trashedAt);
      for (const p of trashed) await deletePhotoPermanently(p.id);
      photos = photos.filter((p) => !p.trashedAt);
      showToast('Trash emptied');
    },
    onNotify: showToast,
  });
}

function showEditor(photoId: string, initialTab?: EditorTab, initialSub?: EditorSubRoute): void {
  const photo = photos.find((p) => p.id === photoId);
  if (!photo) return;
  galleryHandle = null;
  editorHandle?.dispose();
  editorHandle = mountEditorView(appEl, {
    photo,
    getLibrary: () => photos,
    getUserLooks: () => userLooks,
    getFavouriteLookIds: () => favLookIds,
    hasCopiedEdits: () => copiedEdits !== null,
    initialTab,
    initialSub,
    onRouteChange: (tab, sub, opts) => {
      const target: AppRoute = { view: 'editor', photoId, tab, sub };
      if (opts?.preferBack && appHistory.backIfPrevious(target)) return;
      appHistory.push(target);
    },
    onBack: () => {
      pendingBackTransition = true;
      const stepped = appHistory.backTo(
        (r) => r.view === 'gallery',
        { view: 'gallery', mode: 'all', selecting: false },
      );
      if (!stepped) {
        pendingBackTransition = false;
        runViewTransition(() => showGallery('all', false));
      }
    },
    onSaveEdits: async (id, edits, history) => {
      const target = photos.find((p) => p.id === id);
      if (target) {
        target.edits = edits;
        target.history = history;
      }
      await updatePhotoEdits(id, edits, history);
    },
    onToggleFavouritePhoto: async (id) => {
      const target = photos.find((p) => p.id === id);
      if (target) {
        target.favourite = !target.favourite;
        await savePhotoRecord(target);
        showToast(target.favourite ? 'Added to favourites' : 'Removed from favourites');
      }
    },
    onToggleFavouriteLook: (lookId) => {
      if (favLookIds.includes(lookId)) favLookIds = favLookIds.filter((x) => x !== lookId);
      else favLookIds = [...favLookIds, lookId];
      saveFavouriteLookIds(favLookIds);
    },
    onSaveUserLook: (look) => {
      userLooks = [look, ...userLooks];
      saveUserLooks(userLooks);
    },
    onDeleteUserLook: (lookId) => {
      userLooks = userLooks.filter((l) => l.id !== lookId);
      saveUserLooks(userLooks);
      if (favLookIds.includes(lookId)) {
        favLookIds = favLookIds.filter((x) => x !== lookId);
        saveFavouriteLookIds(favLookIds);
      }
    },
    onCopyEdits: (edits) => {
      copiedEdits = edits;
    },
    onPasteEdits: () => copiedEdits,
    onMarkExported: async (id) => {
      const target = photos.find((p) => p.id === id);
      if (target) {
        target.exported = true;
        await savePhotoRecord(target);
      }
    },
    onExportBackup: handleExportBackup,
    onRestoreBackup: handleRestoreBackup,
    onNotify: showToast,
  });
}

async function boot(): Promise<void> {
  try {
    photos = await initAndListPhotos();
  } catch {
    photos = [];
  }
  appHistory.init({ view: 'gallery', mode: 'all', selecting: false }, applyPoppedRoute);
  showGallery('all', false);
  if (detectCapabilities().capacitorNative) {
    try {
      const { App } = await import('@capacitor/app');
      await App.addListener('backButton', () => {
        if (dismissAllOverlays()) return;
        if (appHistory.canGoBack()) {
          window.history.back();
          return;
        }
        void App.exitApp();
      });
    } catch {
      // Ignore if @capacitor/app plugin is unavailable.
    }
  }
}

void boot();
