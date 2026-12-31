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
import type { EditState, FilmLook, PhotoRecord } from './engine/types.ts';
import { registerPwaServiceWorker } from './ts/pwa-register.ts';
import { mountEditorView } from './ui/editor-view.ts';
import { mountGalleryView } from './ui/gallery-view.ts';
import { initTheme } from './ui/themes.ts';

initTheme();
registerPwaServiceWorker();

window.addEventListener('pagehide', () => {
  editorHandle?.dispose();
  editorHandle = null;
});

const appEl = document.getElementById('app')!;

let photos: PhotoRecord[] = [];
let userLooks: FilmLook[] = loadUserLooks();
let favLookIds: string[] = loadFavouriteLookIds();
let copiedEdits: EditState | null = null;
let editorHandle: { dispose: () => void } | null = null;
let galleryHandle: { refresh: () => void } | null = null;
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

function showGallery(): void {
  editorHandle?.dispose();
  editorHandle = null;
  galleryHandle = mountGalleryView(appEl, {
    getPhotos: () => photos,
    onOpenPhoto: (id) => runViewTransition(() => showEditor(id)),
    onImportFiles: async (files) => {
      try {
        showToast(`Importing ${files.length} photo${files.length === 1 ? '' : 's'}…`);
        const added = await importPhotoFiles(files);
        photos = [...added, ...photos];
        galleryHandle?.refresh();
        if (added.length === 1) {
          showEditor(added[0].id);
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

function showEditor(photoId: string): void {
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
    onBack: () => runViewTransition(() => showGallery()),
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
  showGallery();
}

void boot();
