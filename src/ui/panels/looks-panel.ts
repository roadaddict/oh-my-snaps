import { filterLooks, type LookFilterTab } from '../../engine/looks-catalog.ts';
import { applyLutToThumbPixels, loadLookLut } from '../../engine/lut-store.ts';
import type { EditState, FilmLook } from '../../engine/types.ts';
import { ICONS } from '../icons.ts';
import { createVernier } from '../vernier.ts';

// Heart icon placed directly beside All per user request.
const CAT_TABS: readonly { id: LookFilterTab; label: string; iconOnly?: boolean }[] = [
  { id: 'all', label: 'All' },
  { id: 'favs', label: 'Favourites', iconOnly: true },
  { id: 'dehancer', label: 'Dehancer' },
  { id: 'film', label: 'Film' },
  { id: 'cine', label: 'Cine' },
  { id: 'color', label: 'Color' },
  { id: 'bw', label: 'B&W' },
  { id: 'custom', label: 'Custom' },
];

export interface LooksPanelCallbacks {
  getEdits: () => EditState;
  getUserLooks: () => FilmLook[];
  getFavouriteLookIds: () => string[];
  getThumbSource: () => HTMLCanvasElement | ImageBitmap | null;
  onSelectLook: (look: FilmLook) => void;
  onOpenStrength: (look: FilmLook) => void;
  onImportPreset: () => void;
  onSaveRecipe: (name: string) => void;
  onToggleFavouriteLook: (id: string) => void;
}

let cachedCat: LookFilterTab = 'all';

export function createLooksPanel(cb: LooksPanelCallbacks): { el: HTMLElement; refresh: () => void } {
  const el = document.createElement('div');
  el.className = 'oms-looks-panel oms-fade-on-scrub';

  const catsRow = document.createElement('div');
  catsRow.className = 'oms-cat-row no-scrollbar';
  catsRow.setAttribute('role', 'tablist');

  const saveForm = document.createElement('form');
  saveForm.className = 'oms-save-look-form';
  saveForm.hidden = true;
  saveForm.innerHTML = `<input type="text" maxlength="24" placeholder="Name your preset…" aria-label="Preset name" />
    <button type="submit" class="oms-save-look-btn" disabled>Save</button>`;
  const saveInput = saveForm.querySelector('input')!;
  const saveSubmit = saveForm.querySelector('button')!;
  saveInput.addEventListener('input', () => {
    saveSubmit.disabled = !saveInput.value.trim();
  });
  saveForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const trimmed = saveInput.value.trim();
    if (!trimmed) return;
    cb.onSaveRecipe(trimmed);
    saveInput.value = '';
    saveSubmit.disabled = true;
    saveForm.hidden = true;
    cachedCat = 'custom';
    renderCats();
    renderGrid();
  });

  const grid = document.createElement('div');
  grid.className = 'oms-looks-grid no-scrollbar';

  el.append(catsRow, saveForm, grid);

  let thumbBase: { w: number; h: number; px: Uint8ClampedArray; sig: string } | null = null;
  const renderedCache = new Map<string, ImageData>();
  let renderGen = 0;
  let observer: IntersectionObserver | null = null;

  const ensureThumbBase = () => {
    const src = cb.getThumbSource();
    if (!src) return null;
    const sig = `${src.width}x${src.height}`;
    if (thumbBase && thumbBase.sig === sig) return thumbBase;
    const maxD = 112;
    const sc = Math.min(1, maxD / Math.max(src.width, src.height));
    const w = Math.max(1, Math.round(src.width * sc));
    const h = Math.max(1, Math.round(src.height * sc));
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(src, 0, 0, w, h);
    renderedCache.clear();
    thumbBase = { w, h, px: ctx.getImageData(0, 0, w, h).data, sig };
    return thumbBase;
  };

  const renderCats = () => {
    catsRow.innerHTML = '';
    for (const tab of CAT_TABS) {
      const b = document.createElement('button');
      b.type = 'button';
      const active = tab.id === cachedCat;
      b.className = `oms-cat-tab${tab.iconOnly ? ' is-heart' : ''}${active ? ' is-active' : ''}`;
      b.dataset.lookCat = tab.id;
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', String(active));
      if (tab.iconOnly) {
        b.setAttribute('aria-label', 'Favourites');
        b.innerHTML = `${active ? ICONS.heartFill : ICONS.heart}<span class="oms-tab-dot"></span>`;
      } else {
        b.innerHTML = `<span>${tab.label}</span><span class="oms-tab-dot"></span>`;
      }
      b.addEventListener('click', () => {
        cachedCat = tab.id;
        saveForm.hidden = true;
        renderCats();
        renderGrid();
      });
      catsRow.appendChild(b);
    }
  };

  const renderThumbJob = async (
    look: FilmLook,
    cv: HTMLCanvasElement,
    card: HTMLElement,
    base: { w: number; h: number; px: Uint8ClampedArray },
    gen: number,
  ) => {
    if (gen !== renderGen || card.classList.contains('is-ready')) return;
    const cachedImg = renderedCache.get(look.id);
    if (cachedImg) {
      cv.getContext('2d')?.putImageData(cachedImg, 0, 0);
      card.classList.add('is-ready');
      return;
    }
    try {
      const lut = await loadLookLut(look);
      if (gen !== renderGen) return;
      if (lut) {
        const out = applyLutToThumbPixels(base.px, lut);
        const imgData = new ImageData(new Uint8ClampedArray(out), base.w, base.h);
        renderedCache.set(look.id, imgData);
        cv.getContext('2d')?.putImageData(imgData, 0, 0);
        card.classList.add('is-ready');
      }
    } catch {
      // ignore missing/failed thumb render silently
    }
  };

  const renderGrid = () => {
    const gen = ++renderGen;
    observer?.disconnect();
    observer = null;

    const edits = cb.getEdits();
    const favs = new Set(cb.getFavouriteLookIds());
    const looks = filterLooks(cachedCat, cb.getUserLooks(), cb.getFavouriteLookIds());
    const base = ensureThumbBase();

    grid.innerHTML = '';

    if (cachedCat === 'custom') {
      const imp = document.createElement('button');
      imp.type = 'button';
      imp.className = 'oms-look-card oms-look-act';
      imp.innerHTML = `<span class="oms-look-act-box">${ICONS.fileUp}<small>.CUBE/.XMP</small></span><span class="oms-look-nm">Import</span>`;
      imp.addEventListener('click', cb.onImportPreset);

      const save = document.createElement('button');
      save.type = 'button';
      save.className = 'oms-look-card oms-look-act';
      save.innerHTML = `<span class="oms-look-act-box">${ICONS.bookmarkPlus}<small>RECIPE</small></span><span class="oms-look-nm">Save</span>`;
      save.addEventListener('click', () => {
        saveForm.hidden = !saveForm.hidden;
        if (!saveForm.hidden) saveInput.focus();
      });

      grid.append(imp, save);
    }

    const pending = new Map<Element, { look: FilmLook; cv: HTMLCanvasElement; card: HTMLElement }>();
    const immediate: { look: FilmLook; cv: HTMLCanvasElement; card: HTMLElement }[] = [];

    for (let idx = 0; idx < looks.length; idx++) {
      const look = looks[idx];
      const isSel = edits.lookId === look.id;
      const isFav = favs.has(look.id);
      const card = document.createElement('div');
      card.className = `oms-look-card${isSel ? ' is-sel' : ''}${isFav ? ' is-fav' : ''}`;
      card.dataset.lookId = look.id;
      card.setAttribute('role', 'button');
      card.tabIndex = 0;

      const thumb = document.createElement('div');
      thumb.className = 'oms-look-thumb';

      const cv = document.createElement('canvas');
      cv.width = base?.w ?? 96;
      cv.height = base?.h ?? 96;
      thumb.appendChild(cv);

      if (isSel && look.id !== 'original') {
        const ov = document.createElement('span');
        ov.className = 'oms-look-sel-ov tabular-nums';
        ov.innerHTML = `${ICONS.slidersTiny}<em>${Math.round(edits.lookStrength)}</em>`;
        thumb.appendChild(ov);
      } else if (look.id !== 'original' && isFav) {
        const badge = document.createElement('span');
        badge.className = 'oms-look-fav-dot';
        badge.innerHTML = ICONS.heartFill;
        thumb.appendChild(badge);
      }

      const nm = document.createElement('span');
      nm.className = 'oms-look-nm';
      nm.textContent = look.shortName;

      card.append(thumb, nm);
      card.addEventListener('click', () => {
        if (cb.getEdits().lookId === look.id && look.id !== 'original') {
          cb.onOpenStrength(look);
        } else {
          cb.onSelectLook(look);
          renderGrid();
        }
      });
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          card.click();
        }
      });

      grid.appendChild(card);

      if (base) {
        const cachedImg = renderedCache.get(look.id);
        if (look.id === 'original') {
          cv.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(base.px), base.w, base.h), 0, 0);
          card.classList.add('is-ready');
        } else if (cachedImg) {
          cv.getContext('2d')?.putImageData(cachedImg, 0, 0);
          card.classList.add('is-ready');
        } else if (idx < 14) {
          immediate.push({ look, cv, card });
        } else {
          pending.set(card, { look, cv, card });
        }
      }
    }

    if (cachedCat === 'favs' && looks.length <= 1) {
      const hint = document.createElement('p');
      hint.className = 'oms-looks-empty';
      hint.textContent = 'Tap any selected look to star favourites here.';
      grid.appendChild(hint);
    }

    if (base && immediate.length > 0) {
      void (async () => {
        for (const job of immediate) {
          if (gen !== renderGen) return;
          await renderThumbJob(job.look, job.cv, job.card, base, gen);
          await new Promise((r) => requestAnimationFrame(r));
        }
      })();
    }

    if (base && pending.size > 0 && typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            const job = pending.get(entry.target);
            if (!job) continue;
            pending.delete(entry.target);
            observer?.unobserve(entry.target);
            void renderThumbJob(job.look, job.cv, job.card, base, gen);
          }
        },
        { rootMargin: '180px' },
      );
      for (const node of pending.keys()) observer.observe(node);
    } else if (base && pending.size > 0) {
      for (const job of pending.values()) {
        void renderThumbJob(job.look, job.cv, job.card, base, gen);
      }
    }
  };

  renderCats();
  renderGrid();

  return {
    el,
    refresh() {
      renderCats();
      renderGrid();
    },
  };
}

/** Focused Look Strength sub-sheet matching reference Screenshot 13.10.05. */
export function createLookStrengthSheet(
  look: FilmLook,
  getStrength: () => number,
  isFav: () => boolean,
  onInput: (val: number) => void,
  onToggleFav: () => void,
  onDeleteUserLook: ((id: string) => void) | undefined,
  onCancel: () => void,
  onDone: () => void,
): HTMLElement {
  const el = document.createElement('div');
  el.className = 'oms-subsheet';

  const head = document.createElement('div');
  head.className = 'oms-strength-head oms-fade-on-scrub';
  const info = document.createElement('div');
  info.className = 'oms-strength-info';
  info.innerHTML = `<div class="oms-strength-title-row">
    <h3 class="font-display">${look.name}</h3>
    ${look.stockSpec ? `<span class="oms-stock-spec">${look.stockSpec}</span>` : ''}
  </div>
  <p class="oms-strength-desc">${look.description}</p>`;

  const actions = document.createElement('div');
  actions.className = 'oms-strength-acts';

  if (look.isUser && onDeleteUserLook) {
    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'oms-fav-squircle oms-danger';
    delBtn.setAttribute('aria-label', `Delete custom look ${look.name}`);
    delBtn.innerHTML = ICONS.trash;
    delBtn.addEventListener('click', () => {
      onDeleteUserLook(look.id);
      onCancel();
    });
    actions.appendChild(delBtn);
  }

  const favBtn = document.createElement('button');
  favBtn.type = 'button';
  favBtn.className = `oms-fav-squircle${isFav() ? ' is-fav' : ''}`;
  favBtn.setAttribute('aria-label', 'Toggle favourite look');
  favBtn.innerHTML = isFav() ? ICONS.heartFill : ICONS.heart;
  favBtn.addEventListener('click', () => {
    onToggleFav();
    const nowFav = isFav();
    favBtn.classList.toggle('is-fav', nowFav);
    favBtn.innerHTML = nowFav ? ICONS.heartFill : ICONS.heart;
  });

  actions.appendChild(favBtn);
  head.append(info, actions);

  const dial = createVernier({
    label: 'STRENGTH',
    min: 0,
    max: 100,
    step: 1,
    defaultValue: 85,
    value: getStrength(),
    format: (v) => `${Math.round(v)}%`,
    onInput,
  });

  const footer = document.createElement('div');
  footer.className = 'oms-sub-footer oms-fade-on-scrub';
  footer.innerHTML = `
    <button type="button" class="oms-foot-cancel" data-cancel>${ICONS.x} Cancel</button>
    <span class="oms-foot-title">INTENSITY</span>
    <button type="button" class="oms-foot-done" data-done>${ICONS.check} Done</button>`;
  footer.querySelector('[data-cancel]')?.addEventListener('click', onCancel);
  footer.querySelector('[data-done]')?.addEventListener('click', onDone);

  el.append(head, dial.el, footer);
  return el;
}
