import { ACCEPTED_PHOTO_ACCEPT, isSupportedPhotoFile } from '../engine/decoder.ts';
import { isEditModified } from '../engine/edit-math.ts';
import { getPhotoThumbUrl } from '../engine/library-store.ts';
import type { PhotoRecord } from '../engine/types.ts';
import { ICONS } from './icons.ts';
import { openThemeShowcaseModal } from './themes.ts';

export interface GalleryCallbacks {
  getPhotos: () => PhotoRecord[];
  onOpenPhoto: (id: string) => void;
  onImportFiles: (files: File[]) => Promise<void>;
  onToggleFavourite: (ids: string[]) => Promise<void>;
  onMoveToTrash: (ids: string[]) => Promise<void>;
  onRestoreFromTrash: (ids: string[]) => Promise<void>;
  onDeletePermanently: (ids: string[]) => Promise<void>;
  onEmptyTrash: () => Promise<void>;
  onExportBackup: () => Promise<void>;
  onRestoreBackup: (file: File) => Promise<void>;
  onNotify: (msg: string) => void;
}

type GalleryFilter = 'all' | 'fav' | 'edited' | 'trash';

export function mountGalleryView(container: HTMLElement, cb: GalleryCallbacks): { refresh: () => void } {
  let favOnly = false;
  let filterMode: GalleryFilter = 'all';
  let searchText = '';
  let sortMode: 'newest' | 'oldest' | 'name' = 'newest';
  let showSearchBar = false;
  let selecting = false;
  const selected = new Set<string>();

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

  const backupInput = document.createElement('input');
  backupInput.type = 'file';
  backupInput.accept = '.zip,application/zip';
  backupInput.hidden = true;
  backupInput.addEventListener('change', async () => {
    const file = backupInput.files?.[0];
    backupInput.value = '';
    if (file) await cb.onRestoreBackup(file);
  });

  const header = document.createElement('div');
  header.className = 'oms-gal-header';

  const filterBar = document.createElement('div');
  filterBar.className = 'oms-gal-filterbar';
  filterBar.hidden = true;

  const gridWrap = document.createElement('div');
  gridWrap.className = 'oms-gal-scroll';

  const grid = document.createElement('div');
  grid.className = 'oms-gal-grid';
  gridWrap.appendChild(grid);

  const selDock = document.createElement('div');
  selDock.className = 'oms-gal-seldock';
  selDock.hidden = true;

  root.append(header, filterBar, gridWrap, selDock, fileInput, backupInput);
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

  const openOverflowMenu = () => {
    document.querySelector('.oms-gal-menu-ov')?.remove();
    const all = cb.getPhotos();
    const trashCount = all.filter((p) => p.trashedAt).length;
    const ov = document.createElement('div');
    ov.className = 'oms-modal-ov oms-gal-menu-ov';
    ov.setAttribute('role', 'dialog');
    ov.setAttribute('aria-modal', 'true');
    ov.innerHTML = `<div class="oms-modal-card">
      <div class="oms-modal-head">
        <h2 class="font-display">Gallery</h2>
        <button type="button" class="oms-icon-circle" data-close aria-label="Close menu">${ICONS.x}</button>
      </div>
      <div class="oms-more-list">
        <div class="oms-gal-chips">
          <button type="button" class="oms-chip-btn${filterMode === 'all' ? ' is-on' : ''}" data-gf="all">All</button>
          <button type="button" class="oms-chip-btn${filterMode === 'fav' ? ' is-on' : ''}" data-gf="fav">Favourites</button>
          <button type="button" class="oms-chip-btn${filterMode === 'edited' ? ' is-on' : ''}" data-gf="edited">Edited</button>
          <button type="button" class="oms-chip-btn${filterMode === 'trash' ? ' is-on' : ''}" data-gf="trash">Trash${trashCount ? ` (${trashCount})` : ''}</button>
        </div>
        <button type="button" class="oms-more-row" data-act="search">
          <span class="oms-more-row-l">${ICONS.search}<span>Search &amp; sort</span></span>
        </button>
        <button type="button" class="oms-more-row" data-act="styles">
          <span class="oms-more-row-l"><span class="oms-accent-ic">${ICONS.palette}</span><span>Interface &amp; toolbar style</span></span>
        </button>
        <button type="button" class="oms-more-row" data-act="backup">
          <span class="oms-more-row-l">${ICONS.download}<span>Export library ZIP backup</span></span>
        </button>
        <button type="button" class="oms-more-row" data-act="restore">
          <span class="oms-more-row-l">${ICONS.fileUp}<span>Restore from ZIP backup</span></span>
        </button>
        ${trashCount > 0 ? `<button type="button" class="oms-more-row oms-danger" data-act="empty-trash">
          <span class="oms-more-row-l">${ICONS.trash}<span>Empty Trash (${trashCount})</span></span>
        </button>` : ''}
      </div>
    </div>`;
    ov.addEventListener('click', async (e) => {
      const t = e.target as HTMLElement;
      if (t === ov || t.closest('[data-close]')) {
        ov.remove();
        return;
      }
      const gf = t.closest<HTMLButtonElement>('[data-gf]')?.dataset.gf as GalleryFilter | undefined;
      if (gf) {
        filterMode = gf;
        favOnly = gf === 'fav';
        selecting = false;
        selected.clear();
        ov.remove();
        render();
        return;
      }
      const act = t.closest<HTMLButtonElement>('[data-act]')?.dataset.act;
      if (!act) return;
      ov.remove();
      if (act === 'search') {
        showSearchBar = !showSearchBar;
        render();
      } else if (act === 'styles') {
        openThemeShowcaseModal();
      } else if (act === 'backup') {
        await cb.onExportBackup();
      } else if (act === 'restore') {
        backupInput.click();
      } else if (act === 'empty-trash') {
        await cb.onEmptyTrash();
        filterMode = 'all';
        render();
      }
    });
    document.body.appendChild(ov);
  };

  const render = () => {
    const all = cb.getPhotos();
    const nonTrash = all.filter((p) => !p.trashedAt);
    const activeFilter: GalleryFilter = favOnly ? 'fav' : filterMode;
    let visible = activeFilter === 'trash' ? all.filter((p) => p.trashedAt) : [...nonTrash];
    if (activeFilter === 'fav') visible = visible.filter((p) => p.favourite);
    if (activeFilter === 'edited') visible = visible.filter((p) => isEditModified(p.edits));
    if (searchText.trim()) {
      const q = searchText.trim().toLowerCase();
      visible = visible.filter((p) => p.name.toLowerCase().includes(q));
    }
    if (sortMode === 'oldest') visible.sort((a, b) => a.createdAt - b.createdAt);
    else if (sortMode === 'name') visible.sort((a, b) => a.name.localeCompare(b.name));
    else visible.sort((a, b) => b.createdAt - a.createdAt);

    const totalPad = String(nonTrash.length).padStart(2, '0');
    const countLabel =
      activeFilter === 'trash'
        ? `Trash ${String(visible.length).padStart(2, '0')}`
        : activeFilter !== 'all' || searchText.trim()
          ? `${String(visible.length).padStart(2, '0')}/${totalPad}`
          : totalPad;

    header.innerHTML = `<div class="oms-gal-inner">
      <div class="oms-gal-brand">
        <span class="oms-wordmark font-display">Oh My Snaps</span>
        <span class="oms-count tabular-nums">${countLabel}</span>
      </div>
      <div class="oms-gal-actions">
        <button type="button" class="oms-gal-ic${favOnly ? ' is-on' : ''}" data-ga="fav" aria-label="Favourites" aria-pressed="${favOnly}">${ICONS.heart}</button>
        <button type="button" class="oms-gal-ic" data-ga="styles" aria-label="Interface and toolbar styles">${ICONS.palette}</button>
        <button type="button" class="oms-gal-ic" data-ga="menu" aria-label="Gallery menu">${ICONS.more}</button>
        <button type="button" class="oms-gal-select-btn" data-ga="select" aria-pressed="${selecting}">${selecting ? 'Done' : 'Select'}</button>
      </div>
    </div>`;

    header.querySelector('[data-ga="fav"]')?.addEventListener('click', () => {
      favOnly = !favOnly;
      filterMode = favOnly ? 'fav' : 'all';
      render();
    });
    header.querySelector('[data-ga="styles"]')?.addEventListener('click', () => openThemeShowcaseModal());
    header.querySelector('[data-ga="menu"]')?.addEventListener('click', openOverflowMenu);
    header.querySelector('[data-ga="select"]')?.addEventListener('click', () => {
      selecting = !selecting;
      selected.clear();
      render();
    });

    filterBar.hidden = !showSearchBar && activeFilter !== 'trash';
    if (!filterBar.hidden) {
      filterBar.innerHTML = `<div class="oms-gal-filter-inner">
        ${activeFilter === 'trash' ? `<button type="button" class="oms-chip-btn" data-exit-trash>← Back to Gallery</button>` : ''}
        ${showSearchBar ? `
          <input type="search" class="oms-gal-search" placeholder="Search frames…" value="${searchText.replace(/"/g, '&quot;')}" aria-label="Search photos" />
          <select class="oms-tonal-select" aria-label="Sort photos">
            <option value="newest"${sortMode === 'newest' ? ' selected' : ''}>Newest</option>
            <option value="oldest"${sortMode === 'oldest' ? ' selected' : ''}>Oldest</option>
            <option value="name"${sortMode === 'name' ? ' selected' : ''}>Name</option>
          </select>` : ''}
      </div>`;
      filterBar.querySelector('[data-exit-trash]')?.addEventListener('click', () => {
        filterMode = 'all';
        selecting = false;
        selected.clear();
        render();
      });
      filterBar.querySelector<HTMLInputElement>('.oms-gal-search')?.addEventListener('input', (e) => {
        searchText = (e.target as HTMLInputElement).value;
        render();
      });
      filterBar.querySelector<HTMLSelectElement>('select')?.addEventListener('change', (e) => {
        sortMode = (e.target as HTMLSelectElement).value as 'newest' | 'oldest' | 'name';
        render();
      });
    }

    grid.innerHTML = '';

    // Clean first-tile "Add photo" squircle (no format clutter subtitles)
    if (activeFilter !== 'trash' && !selecting) {
      const addTile = document.createElement('button');
      addTile.type = 'button';
      addTile.className = 'oms-gal-add';
      addTile.setAttribute('aria-label', 'Add photo');
      addTile.innerHTML = `<span class="oms-gal-add-squircle">${ICONS.plus}</span><span class="oms-gal-add-lbl">Add photo</span>`;
      addTile.addEventListener('click', () => fileInput.click());
      grid.appendChild(addTile);
    }

    for (const photo of visible) {
      const tile = document.createElement('div');
      tile.className = `oms-gal-tile${selected.has(photo.id) ? ' is-sel' : ''}`;
      tile.dataset.photoId = photo.id;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'oms-gal-thumb-btn';
      btn.setAttribute('aria-label', `${photo.name}${photo.favourite ? ', favourite' : ''}`);

      const img = document.createElement('img');
      img.alt = photo.name;
      img.loading = 'lazy';
      img.decoding = 'async';
      if (photo.isSample && photo.sampleUrl) {
        img.src = photo.sampleUrl;
      } else {
        void getPhotoThumbUrl(photo).then((u) => {
          if (u) img.src = u;
        });
      }
      btn.appendChild(img);

      if (photo.isRaw || photo.isHeif) {
        const badge = document.createElement('span');
        badge.className = 'oms-tile-badge';
        badge.textContent = photo.rawFormat || (photo.isRaw ? 'RAW' : 'HEIF');
        btn.appendChild(badge);
      }

      if (isEditModified(photo.edits)) {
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
        if (activeFilter === 'trash') {
          void cb.onRestoreFromTrash([photo.id]).then(render);
          return;
        }
        cb.onOpenPhoto(photo.id);
      });

      tile.appendChild(btn);

      if (!selecting && activeFilter !== 'trash') {
        const heart = document.createElement('button');
        heart.type = 'button';
        heart.className = `oms-tile-fav${photo.favourite ? ' is-fav' : ''}`;
        heart.setAttribute('aria-label', photo.favourite ? `Unfavourite ${photo.name}` : `Favourite ${photo.name}`);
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

    if (visible.length === 0 && activeFilter !== 'all') {
      const empty = document.createElement('div');
      empty.className = 'oms-gal-empty';
      empty.textContent = activeFilter === 'trash' ? 'Trash is empty.' : activeFilter === 'fav' ? 'No favourite frames yet.' : 'No matching frames.';
      grid.appendChild(empty);
    }

    selDock.hidden = !selecting;
    if (selecting) {
      const count = selected.size;
      const isTrash = activeFilter === 'trash';
      selDock.innerHTML = isTrash
        ? `<span class="oms-sel-count tabular-nums">${count} selected</span>
           <button type="button" class="oms-sel-act" data-sa="restore"${count ? '' : ' disabled'}>Restore</button>
           <button type="button" class="oms-sel-act is-danger" data-sa="delete"${count ? '' : ' disabled'}>Delete</button>`
        : `<span class="oms-sel-count tabular-nums">${count} selected</span>
           <button type="button" class="oms-sel-act" data-sa="fav"${count ? '' : ' disabled'}>${ICONS.heart} Favourite</button>
           <button type="button" class="oms-sel-act is-danger" data-sa="trash"${count ? '' : ' disabled'}>${ICONS.trash} Delete</button>`;
      selDock.querySelector('[data-sa="fav"]')?.addEventListener('click', async () => {
        await cb.onToggleFavourite(Array.from(selected));
        selecting = false;
        selected.clear();
        render();
      });
      selDock.querySelector('[data-sa="trash"]')?.addEventListener('click', async () => {
        await cb.onMoveToTrash(Array.from(selected));
        selecting = false;
        selected.clear();
        render();
      });
      selDock.querySelector('[data-sa="restore"]')?.addEventListener('click', async () => {
        await cb.onRestoreFromTrash(Array.from(selected));
        selecting = false;
        selected.clear();
        render();
      });
      selDock.querySelector('[data-sa="delete"]')?.addEventListener('click', async () => {
        await cb.onDeletePermanently(Array.from(selected));
        selecting = false;
        selected.clear();
        render();
      });
    }
  };

  render();
  return { refresh: render };
}
