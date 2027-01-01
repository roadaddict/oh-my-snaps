import { ACCEPTED_PHOTO_ACCEPT, isSupportedPhotoFile } from '../engine/decoder.ts';
import { buildCssFilterPreview, isEditModified } from '../engine/edit-math.ts';
import { getPhotoThumbUrl } from '../engine/library-store.ts';
import type { PhotoRecord } from '../engine/types.ts';
import type { GalleryMode } from '../ts/app-history.ts';
import { ICONS } from './icons.ts';
import { openThemeShowcaseModal } from './themes.ts';

export interface GalleryCallbacks {
  getPhotos: () => PhotoRecord[];
  initialMode?: GalleryMode;
  initialSelecting?: boolean;
  onStateChange?: (mode: GalleryMode, selecting: boolean, opts?: { preferBack?: boolean }) => void;
  onOpenPhoto: (id: string) => void;
  onImportFiles: (files: File[]) => Promise<void>;
  onToggleFavourite: (ids: string[]) => Promise<void>;
  onMoveToTrash: (ids: string[]) => Promise<void>;
  onRestoreFromTrash: (ids: string[]) => Promise<void>;
  onDeletePermanently: (ids: string[]) => Promise<void>;
  onEmptyTrash: () => Promise<void>;
  onNotify: (msg: string) => void;
}

type GalleryViewMode = GalleryMode;

const TIPS_HIDDEN_KEY = 'oms.galleryTipsHidden';
const STUDIO_TIPS: readonly { tag: string; title: string; body: string }[] = [
  { tag: 'Looks', title: 'Load custom LUTs', body: 'Import .cube LUTs & .xmp presets via Options → Load LUT.' },
  { tag: 'Looks', title: 'Save your recipe', body: 'Store any edit stack as a reusable Look in Looks → Custom.' },
  { tag: 'Film', title: 'Grain & halation', body: 'Sculpt 35mm grain, bloom & print stocks on the Film rail.' },
  { tag: 'Colour', title: 'Color Wheels', body: 'Grade Shadows, Midtones & Highlights in Colour → Wheels.' },
  { tag: 'Light', title: 'Local Spot masks', body: 'Tap directly on a photo in Light to sculpt just that spot.' },
  { tag: 'Colour', title: 'Color Match', body: 'Borrow the palette & mood of any photo in Colour → Match.' },
];

function readTipsHidden(): boolean {
  try {
    return localStorage.getItem(TIPS_HIDDEN_KEY) === '1';
  } catch {
    return false;
  }
}

function writeTipsHidden(hidden: boolean): void {
  try {
    localStorage.setItem(TIPS_HIDDEN_KEY, hidden ? '1' : '0');
  } catch {
    // Ignore storage failures.
  }
}

export function mountGalleryView(
  container: HTMLElement,
  cb: GalleryCallbacks,
): { refresh: () => void; applyState: (mode: GalleryMode, selecting: boolean) => void } {
  let viewMode: GalleryViewMode = cb.initialMode ?? 'all';
  let selecting = Boolean(cb.initialSelecting);
  let shouldCascade = true;
  let prevSelecting = selecting;
  let tipsHidden = readTipsHidden();
  const selected = new Set<string>();
  const notifyState = (preferBack = false) => {
    cb.onStateChange?.(viewMode, selecting, { preferBack });
  };

  const root = document.createElement('div');
  root.className = 'oms-gallery';

  const fileInput = document.createElement('input');
  fileInput.type = 'file';
  fileInput.accept = ACCEPTED_PHOTO_ACCEPT;
  fileInput.multiple = true;
  fileInput.hidden = true;
  fileInput.addEventListener('change', async () => {
    const files = Array.from(fileInput.files || []).filter(isSupportedPhotoFile);
    fileInput.value = '';
    if (files.length) await cb.onImportFiles(files);
  });

  const header = document.createElement('div');
  header.className = 'oms-gal-header';

  const trashBar = document.createElement('div');
  trashBar.className = 'oms-gal-trashbar';
  trashBar.hidden = true;

  const gridWrap = document.createElement('div');
  gridWrap.className = 'oms-gal-scroll';

  const grid = document.createElement('div');
  grid.className = 'oms-gal-grid';

  const tipsEl = document.createElement('section');
  tipsEl.className = 'oms-gal-tips';
  tipsEl.setAttribute('aria-label', 'Studio tips');
  tipsEl.hidden = true;

  gridWrap.append(trashBar, grid, tipsEl);

  const ambient = document.createElement('div');
  ambient.className = 'oms-gal-ambient';
  ambient.setAttribute('aria-hidden', 'true');

  const dock = document.createElement('div');
  dock.className = 'oms-gal-dock';

  root.append(ambient, header, gridWrap, dock, fileInput);
  container.innerHTML = '';
  container.appendChild(root);

  // Drag & drop import
  root.addEventListener('dragover', (e) => {
    e.preventDefault();
    root.classList.add('is-drag');
  });
  root.addEventListener('dragleave', (e) => {
    if (e.target === root) root.classList.remove('is-drag');
  });
  root.addEventListener('drop', async (e) => {
    e.preventDefault();
    root.classList.remove('is-drag');
    const files = Array.from(e.dataTransfer?.files || []).filter(isSupportedPhotoFile);
    if (files.length) await cb.onImportFiles(files);
  });

  const render = () => {
    const all = cb.getPhotos();
    const nonTrash = all.filter((p) => !p.trashedAt);
    const trashed = all.filter((p) => p.trashedAt);
    if (viewMode === 'trash' && trashed.length === 0) viewMode = 'all';

    let visible = viewMode === 'trash' ? [...trashed] : [...nonTrash];
    if (viewMode === 'fav') visible = visible.filter((p) => p.favourite);
    visible.sort((a, b) => b.createdAt - a.createdAt);

    const favOnly = viewMode === 'fav';
    const totalPad = String(nonTrash.length).padStart(2, '0');
    const countLabel =
      viewMode === 'trash'
        ? `Trash ${String(visible.length).padStart(2, '0')}`
        : favOnly
          ? `${String(visible.length).padStart(2, '0')}/${totalPad}`
          : totalPad;

    // Minimal top header — Favs & Select live in the bottom 3-key console
    header.innerHTML = `<div class="oms-gal-inner">
      <div class="oms-gal-brand">
        <span class="oms-wordmark font-display">Oh My Snaps</span>
        <span class="oms-count tabular-nums">${countLabel}</span>
      </div>
      <div class="oms-gal-actions">
        <button type="button" class="oms-gal-ic" data-ga="styles" aria-label="Interface and toolbar styles">${ICONS.palette}</button>
      </div>
    </div>`;

    header.querySelector('[data-ga="styles"]')?.addEventListener('click', () => openThemeShowcaseModal());

    // Discreet trash bar shown ONLY when trashed frames exist
    trashBar.hidden = trashed.length === 0 && viewMode !== 'trash';
    if (!trashBar.hidden) {
      trashBar.innerHTML = viewMode === 'trash'
        ? `<div class="oms-gal-trash-inner">
            <button type="button" class="oms-chip-btn" data-tr="back">← Back to Gallery</button>
            <button type="button" class="oms-chip-btn oms-danger" data-tr="empty">Empty Trash (${trashed.length})</button>
           </div>`
        : `<div class="oms-gal-trash-inner">
            <span class="oms-trash-meta tabular-nums">${trashed.length} in Trash</span>
            <button type="button" class="oms-chip-btn" data-tr="view">View Trash</button>
           </div>`;
      trashBar.querySelector('[data-tr="view"]')?.addEventListener('click', () => {
        viewMode = 'trash';
        selecting = false;
        selected.clear();
        shouldCascade = true;
        notifyState(false);
        render();
      });
      trashBar.querySelector('[data-tr="back"]')?.addEventListener('click', () => {
        viewMode = 'all';
        selecting = false;
        selected.clear();
        shouldCascade = true;
        notifyState(true);
        render();
      });
      trashBar.querySelector('[data-tr="empty"]')?.addEventListener('click', async () => {
        await cb.onEmptyTrash();
        viewMode = 'all';
        shouldCascade = true;
        notifyState(true);
        render();
      });
    }

    grid.innerHTML = '';

    for (let idx = 0; idx < visible.length; idx++) {
      const photo = visible[idx];
      const tile = document.createElement('div');
      tile.className = `oms-gal-tile${selected.has(photo.id) ? ' is-sel' : ''}${shouldCascade ? ' is-enter' : ''}`;
      if (shouldCascade) {
        tile.style.setProperty('--oms-i', String(Math.min(idx, 12)));
      }
      tile.dataset.photoId = photo.id;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'oms-gal-thumb-btn';
      btn.setAttribute('aria-label', `${photo.name}${photo.favourite ? ', favourite' : ''}`);

      const img = document.createElement('img');
      img.alt = photo.name;
      img.loading = 'lazy';
      img.decoding = 'async';
      const cssFilter = buildCssFilterPreview(photo.edits);
      if (cssFilter !== 'none') img.style.filter = cssFilter;
      const rot = photo.edits.crop.rotation;
      const fx = photo.edits.crop.flipX ? -1 : 1;
      const fy = photo.edits.crop.flipY ? -1 : 1;
      if (rot !== 0 || fx !== 1 || fy !== 1) {
        img.style.transform = `rotate(${rot}deg) scale(${fx}, ${fy})`;
      }
      if (photo.isSample && photo.sampleUrl) {
        img.src = photo.sampleUrl;
      } else {
        void getPhotoThumbUrl(photo).then((u) => {
          if (u) img.src = u;
        });
      }
      btn.appendChild(img);

      if ((photo.isRaw || photo.isHeif) && !selecting) {
        const badge = document.createElement('span');
        badge.className = 'oms-tile-badge';
        badge.textContent = photo.rawFormat || (photo.isRaw ? 'RAW' : 'HEIF');
        btn.appendChild(badge);
      }

      if (isEditModified(photo.edits) && !selecting) {
        const ed = document.createElement('span');
        ed.className = 'oms-tile-edited';
        ed.innerHTML = ICONS.slidersTiny;
        btn.appendChild(ed);
      }

      if (selecting) {
        const chk = document.createElement('span');
        chk.className = `oms-tile-check${selected.has(photo.id) ? ' is-on' : ''}`;
        chk.innerHTML = selected.has(photo.id) ? ICONS.check : '';
        btn.appendChild(chk);
      }

      btn.addEventListener('click', () => {
        if (selecting) {
          if (selected.has(photo.id)) selected.delete(photo.id);
          else selected.add(photo.id);
          render();
          return;
        }
        if (viewMode === 'trash') {
          void cb.onRestoreFromTrash([photo.id]).then(render);
          return;
        }
        cb.onOpenPhoto(photo.id);
      });

      tile.appendChild(btn);

      if (!selecting && viewMode !== 'trash') {
        const heart = document.createElement('button');
        heart.type = 'button';
        heart.className = `oms-tile-fav${photo.favourite ? ' is-fav' : ''}`;
        heart.setAttribute('aria-label', photo.favourite ? `Remove ${photo.name} from favourites` : `Add ${photo.name} to favourites`);
        heart.setAttribute('aria-pressed', String(photo.favourite));
        heart.innerHTML = photo.favourite ? ICONS.heartFill : ICONS.heart;
        heart.addEventListener('click', (e) => {
          e.stopPropagation();
          void cb.onToggleFavourite([photo.id]).then(render);
        });
        tile.appendChild(heart);
      }

      grid.appendChild(tile);
    }

    if (visible.length === 0 && viewMode === 'fav') {
      const empty = document.createElement('div');
      empty.className = 'oms-gal-empty';
      empty.innerHTML = `<p class="font-display oms-gal-empty-title">No favourite frames yet</p>
        <p class="oms-gal-empty-sub">Tap the heart on any frame to keep it here.</p>
        <button type="button" class="oms-chip-btn" data-show-all>Show all frames</button>`;
      empty.querySelector('[data-show-all]')?.addEventListener('click', () => {
        viewMode = 'all';
        shouldCascade = true;
        notifyState(true);
        render();
      });
      grid.appendChild(empty);
    } else if (visible.length === 0 && viewMode === 'all') {
      const empty = document.createElement('div');
      empty.className = 'oms-gal-empty';
      empty.innerHTML = `<p class="font-display oms-gal-empty-title">No photos yet</p>
        <p class="oms-gal-empty-sub">Tap Add photo below or drop images anywhere.</p>`;
      grid.appendChild(empty);
    }

    dock.hidden = !selecting && viewMode === 'trash';
    dock.classList.toggle('is-sel', selecting);
    if (selecting !== prevSelecting) {
      dock.classList.remove('is-swap');
      void dock.offsetWidth;
      dock.classList.add('is-swap');
      prevSelecting = selecting;
    }

    if (!dock.hidden) {
      if (selecting) {
        const count = selected.size;
        const isTrash = viewMode === 'trash';
        dock.innerHTML = isTrash
          ? `<span class="oms-gal-sel-count tabular-nums">${count} sel</span>
             <button type="button" class="oms-sel-act" data-sa="restore"${count ? '' : ' disabled'}>Restore</button>
             <button type="button" class="oms-sel-act oms-danger" data-sa="delete"${count ? '' : ' disabled'}>Delete</button>
             <button type="button" class="oms-gal-done-key" data-ga="select">Done</button>`
          : `<span class="oms-gal-sel-count tabular-nums">${count} sel</span>
             <button type="button" class="oms-sel-act" data-sa="fav"${count ? '' : ' disabled'}>${ICONS.heart}<span>Fav</span></button>
             <button type="button" class="oms-sel-act oms-danger" data-sa="trash"${count ? '' : ' disabled'}>${ICONS.trash}<span>Del</span></button>
             <button type="button" class="oms-gal-done-key" data-ga="select">Done</button>`;
        dock.querySelector('[data-ga="select"]')?.addEventListener('click', () => {
          selecting = false;
          selected.clear();
          notifyState(true);
          render();
        });
        dock.querySelector('[data-sa="fav"]')?.addEventListener('click', async () => {
          await cb.onToggleFavourite(Array.from(selected));
          selecting = false;
          selected.clear();
          notifyState(true);
          render();
        });
        dock.querySelector('[data-sa="trash"]')?.addEventListener('click', async () => {
          await cb.onMoveToTrash(Array.from(selected));
          selecting = false;
          selected.clear();
          notifyState(true);
          render();
        });
        dock.querySelector('[data-sa="restore"]')?.addEventListener('click', async () => {
          await cb.onRestoreFromTrash(Array.from(selected));
          selecting = false;
          selected.clear();
          notifyState(true);
          render();
        });
        dock.querySelector('[data-sa="delete"]')?.addEventListener('click', async () => {
          await cb.onDeletePermanently(Array.from(selected));
          selecting = false;
          selected.clear();
          notifyState(true);
          render();
        });
      } else {
        dock.innerHTML = `<button type="button" class="oms-gal-sunken-key${favOnly ? ' is-on' : ''}" data-ga="fav" aria-label="${favOnly ? 'Show all photos' : 'Show favourite photos'}" aria-pressed="${favOnly}">${favOnly ? ICONS.heartFill : ICONS.heart}<span class="oms-gal-key-lbl">Favs</span></button>
          <button type="button" class="oms-gal-add-key" aria-label="Add photo"><span class="oms-gal-add-ic">${ICONS.plus}</span><span>Add photo</span></button>
          <button type="button" class="oms-gal-sunken-key" data-ga="select" aria-label="Select photos">${ICONS.selectBox}<span class="oms-gal-key-lbl">Select</span></button>`;
        dock.querySelector('[data-ga="fav"]')?.addEventListener('click', () => {
          viewMode = viewMode === 'fav' ? 'all' : 'fav';
          shouldCascade = true;
          notifyState(viewMode === 'all' && !selecting);
          render();
        });
        dock.querySelector('.oms-gal-add-key')?.addEventListener('click', () => fileInput.click());
        dock.querySelector('[data-ga="select"]')?.addEventListener('click', () => {
          selecting = true;
          selected.clear();
          notifyState(false);
          render();
        });
      }
    }

    const showTipsSection = viewMode === 'all' && !selecting && nonTrash.length > 0 && nonTrash.length <= 9;
    tipsEl.hidden = !showTipsSection;
    tipsEl.classList.toggle('is-collapsed', showTipsSection && tipsHidden);
    if (showTipsSection) {
      if (tipsHidden) {
        tipsEl.innerHTML = `<button type="button" class="oms-gal-tips-show" data-gal-tips-show>Show studio tips</button>`;
        tipsEl.querySelector('[data-gal-tips-show]')?.addEventListener('click', () => {
          tipsHidden = false;
          writeTipsHidden(false);
          render();
        });
      } else {
        tipsEl.innerHTML = `<div class="oms-gal-tips-head">
            <span>Studio tips</span>
            <button type="button" class="oms-gal-tips-hide" data-gal-tips-hide aria-label="Hide studio tips">Hide ×</button>
          </div>
          <div class="oms-gal-tips-rail no-scrollbar">
            ${STUDIO_TIPS.map((t) => `<article class="oms-gal-tip-card">
              <div class="oms-gal-tip-tag">${t.tag}</div>
              <div class="oms-gal-tip-title">${t.title}</div>
              <div class="oms-gal-tip-body">${t.body}</div>
            </article>`).join('')}
          </div>`;
        tipsEl.querySelector('[data-gal-tips-hide]')?.addEventListener('click', () => {
          tipsHidden = true;
          writeTipsHidden(true);
          render();
        });
      }
    } else {
      tipsEl.innerHTML = '';
    }

    shouldCascade = false;
  };

  render();
  return {
    refresh: render,
    applyState(mode: GalleryMode, nextSelecting: boolean) {
      if (viewMode === mode && selecting === nextSelecting) return;
      const prevMode = viewMode;
      viewMode = mode;
      selecting = nextSelecting;
      if (!selecting) selected.clear();
      shouldCascade = mode !== prevMode;
      render();
    },
  };
}
