import { bakePrintMediumLut33 } from '../../engine/dehancer/film-chemistry.ts';
import { filterLooks, getLookById, type LookFilterTab } from '../../engine/looks-catalog.ts';
import {
  applyLutToThumbPixels,
  applyRecipeToThumbPixels,
  getPrintLutKey,
  loadBinaryLut,
  loadLookLut,
} from '../../engine/lut-store.ts';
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
  getScrollRoot?: () => HTMLElement | null;
  onSelectLook: (look: FilmLook) => void;
  onOpenStrength: (look: FilmLook) => void;
  onImportPreset: () => void;
  onSaveRecipe: (name: string) => void;
  onToggleFavouriteLook: (id: string) => void;
}

let cachedCat: LookFilterTab = 'all';

// Module-level thumbnail cache with separate sampleCanvas (drawImage) and pure-CPU encodeCanvas
// (putImageData + toDataURL ONLY — never drawImage, so toDataURL never flushes Chromium's GPU queue).
let sampleCanvas: HTMLCanvasElement | null = null;
let encodeCanvas: HTMLCanvasElement | null = null;
let cachedSrcRef: HTMLCanvasElement | ImageBitmap | null = null;
let cachedBase: { w: number; h: number; px: Uint8ClampedArray } | null = null;
const thumbUrlCache = new Map<string, string>();

function ensureSharedThumbBase(
  src: HTMLCanvasElement | ImageBitmap | null,
): { w: number; h: number; px: Uint8ClampedArray } | null {
  if (!src) return null;
  if (src === cachedSrcRef && cachedBase) return cachedBase;
  const maxD = 112;
  const sc = Math.min(1, maxD / Math.max(src.width, src.height));
  const w = Math.max(1, Math.round(src.width * sc));
  const h = Math.max(1, Math.round(src.height * sc));
  if (!sampleCanvas) sampleCanvas = document.createElement('canvas');
  sampleCanvas.width = w;
  sampleCanvas.height = h;
  const ctx = sampleCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(src, 0, 0, w, h);
  thumbUrlCache.clear();
  cachedSrcRef = src;
  cachedBase = { w, h, px: ctx.getImageData(0, 0, w, h).data };
  return cachedBase;
}

function encodeThumbDataUrl(w: number, h: number, pixels: Uint8ClampedArray): string {
  if (!encodeCanvas) encodeCanvas = document.createElement('canvas');
  if (encodeCanvas.width !== w || encodeCanvas.height !== h) {
    encodeCanvas.width = w;
    encodeCanvas.height = h;
  }
  const ctx = encodeCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return '';
  ctx.putImageData(new ImageData(new Uint8ClampedArray(pixels), w, h), 0, 0);
  return encodeCanvas.toDataURL('image/jpeg', 0.84);
}

export function createLooksPanel(cb: LooksPanelCallbacks): {
  el: HTMLElement;
  hydrateThumbs: () => void;
  refresh: () => void;
  syncSelection: () => void;
  dispose: () => void;
} {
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

  let renderGen = 0;
  let observer: IntersectionObserver | null = null;
  let pending = new Map<Element, { look: FilmLook; img: HTMLImageElement; card: HTMLElement }>();
  let mountedCards: { look: FilmLook; img: HTMLImageElement; card: HTMLElement }[] = [];
  const cardById = new Map<string, HTMLElement>();

  const syncCardBadge = (card: HTMLElement, lookId: string, isSel: boolean, isFav: boolean, strength: number) => {
    card.classList.toggle('is-sel', isSel);
    card.classList.toggle('is-fav', isFav);
    const thumb = card.querySelector('.oms-look-thumb');
    if (!thumb) return;
    thumb.querySelector('.oms-look-sel-ov')?.remove();
    thumb.querySelector('.oms-look-fav-dot')?.remove();
    if (isSel && lookId !== 'original') {
      const ov = document.createElement('span');
      ov.className = 'oms-look-sel-ov tabular-nums';
      ov.innerHTML = `${ICONS.slidersTiny}<em>${Math.round(strength)}</em>`;
      thumb.appendChild(ov);
    } else if (lookId !== 'original' && isFav) {
      const badge = document.createElement('span');
      badge.className = 'oms-look-fav-dot';
      badge.innerHTML = ICONS.heartFill;
      thumb.appendChild(badge);
    }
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
        if (tab.id === cachedCat) return;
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
    img: HTMLImageElement,
    card: HTMLElement,
    base: { w: number; h: number; px: Uint8ClampedArray },
    gen: number,
  ) => {
    if (gen !== renderGen || card.classList.contains('is-ready')) return;
    const hit = thumbUrlCache.get(look.id);
    if (hit) {
      img.src = hit;
      card.classList.add('is-ready');
      return;
    }
    try {
      if (look.recipeEdits) {
        const recipe = look.recipeEdits;
        const baseLook =
          recipe.lookId && recipe.lookId !== 'original' && recipe.lookId !== look.id
            ? getLookById(recipe.lookId, cb.getUserLooks())
            : null;
        let baseLut: Float32Array | null = null;
        let isChemBase = false;
        let printLut: Float32Array | null = null;
        let printMix = 1;

        if (baseLook && !baseLook.recipeEdits) {
          if (baseLook.chemistry) {
            baseLut = await loadLookLut(baseLook, {
              filmPush: recipe.pushPull,
              colorDensity: recipe.filmDensity,
              filmCompression: recipe.filmCompression,
              printMediumOverride: recipe.printMedium ?? 'auto',
            });
            isChemBase = true;
          } else {
            try {
              baseLut = await loadLookLut(baseLook);
            } catch {
              baseLut = null;
            }
            const printKey = getPrintLutKey(recipe.printMedium ?? 'auto', baseLook);
            if (printKey) {
              try {
                printLut = await loadBinaryLut(printKey);
              } catch {
                printLut = null;
              }
            }
            printMix =
              recipe.printMedium && recipe.printMedium !== 'auto'
                ? 1
                : (recipe.lookStrength ?? 100) / 100;
          }
        } else if (recipe.printMedium && recipe.printMedium !== 'auto') {
          printLut = bakePrintMediumLut33(recipe.printMedium);
          printMix = 1;
        }

        if (gen !== renderGen) return;
        const out = applyRecipeToThumbPixels(base.px, recipe, {
          baseLut,
          isChemBase,
          printLut,
          printMix,
        });
        const url = encodeThumbDataUrl(base.w, base.h, out);
        if (url) {
          thumbUrlCache.set(look.id, url);
          img.src = url;
          card.classList.add('is-ready');
        }
        return;
      }

      const lut = await loadLookLut(look);
      if (gen !== renderGen) return;
      if (lut) {
        const out = applyLutToThumbPixels(base.px, lut);
        const url = encodeThumbDataUrl(base.w, base.h, out);
        if (url) {
          thumbUrlCache.set(look.id, url);
          img.src = url;
          card.classList.add('is-ready');
        }
      }
    } catch {
      // ignore missing/failed thumb render silently
    }
  };

  const hydrateThumbs = () => {
    const base = ensureSharedThumbBase(cb.getThumbSource());
    if (!base) return;
    const gen = ++renderGen;
    observer?.disconnect();
    observer = null;
    pending.clear();

    const isDesktop = typeof window !== 'undefined' && window.innerWidth >= 1024;
    const ioRoot = isDesktop
      ? (cb.getScrollRoot?.() ?? el.closest<HTMLElement>('.oms-panel-host') ?? null)
      : grid;
    const eagerLimit = isDesktop ? 12 : 6;

    const CONCURRENCY = 4;
    const queue: { look: FilmLook; img: HTMLImageElement; card: HTMLElement }[] = [];
    const queued = new Set<string>();
    let active = 0;

    const pump = () => {
      while (active < CONCURRENCY && queue.length > 0 && gen === renderGen) {
        const job = queue.shift()!;
        active++;
        void renderThumbJob(job.look, job.img, job.card, base, gen).finally(() => {
          active--;
          if (gen === renderGen) pump();
        });
      }
    };

    const enqueue = (job: { look: FilmLook; img: HTMLImageElement; card: HTMLElement }) => {
      if (queued.has(job.look.id) || job.card.classList.contains('is-ready')) return;
      queued.add(job.look.id);
      queue.push(job);
      pump();
    };

    let eagerCount = 0;
    for (const job of mountedCards) {
      if (job.card.classList.contains('is-ready')) continue;
      if (job.look.id === 'original') {
        let origUrl = thumbUrlCache.get('original');
        if (!origUrl) {
          origUrl = encodeThumbDataUrl(base.w, base.h, base.px);
          if (origUrl) thumbUrlCache.set('original', origUrl);
        }
        if (origUrl) {
          job.img.src = origUrl;
          job.card.classList.add('is-ready');
        }
        continue;
      }
      const cachedUrl = thumbUrlCache.get(job.look.id);
      if (cachedUrl) {
        job.img.src = cachedUrl;
        job.card.classList.add('is-ready');
      } else if (eagerCount < eagerLimit) {
        eagerCount++;
        enqueue(job);
      } else {
        pending.set(job.card, job);
      }
    }

    if (pending.size > 0 && typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            const job = pending.get(entry.target);
            if (!job) continue;
            pending.delete(entry.target);
            observer?.unobserve(entry.target);
            enqueue(job);
          }
        },
        { root: ioRoot, rootMargin: '160px' },
      );
      for (const node of pending.keys()) observer.observe(node);
    } else if (pending.size > 0) {
      for (const job of pending.values()) enqueue(job);
    }
  };

  const renderGrid = () => {
    renderGen++;
    observer?.disconnect();
    observer = null;
    pending.clear();
    mountedCards = [];
    cardById.clear();

    const edits = cb.getEdits();
    const favs = new Set(cb.getFavouriteLookIds());
    const looks = filterLooks(cachedCat, cb.getUserLooks(), cb.getFavouriteLookIds());

    grid.innerHTML = '';
    const frag = document.createDocumentFragment();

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

      frag.append(imp, save);
    }

    for (let idx = 0; idx < looks.length; idx++) {
      const look = looks[idx];
      const isSel = edits.lookId === look.id;
      const isFav = favs.has(look.id);
      const card = document.createElement('div');
      card.className = 'oms-look-card';
      card.dataset.lookId = look.id;
      card.setAttribute('role', 'button');
      card.tabIndex = 0;

      const thumb = document.createElement('div');
      thumb.className = 'oms-look-thumb';

      const img = document.createElement('img');
      img.className = 'oms-look-img';
      img.alt = '';
      img.decoding = 'async';
      thumb.appendChild(img);

      const nm = document.createElement('span');
      nm.className = 'oms-look-nm';
      nm.textContent = look.shortName;

      card.append(thumb, nm);
      syncCardBadge(card, look.id, isSel, isFav, edits.lookStrength);
      cardById.set(look.id, card);

      card.addEventListener('click', () => {
        const curEdits = cb.getEdits();
        if (curEdits.lookId === look.id && look.id !== 'original') {
          cb.onOpenStrength(look);
        } else {
          const prevId = curEdits.lookId;
          cb.onSelectLook(look);
          const nextEdits = cb.getEdits();
          const curFavs = new Set(cb.getFavouriteLookIds());
          const prevCard = cardById.get(prevId);
          if (prevCard) syncCardBadge(prevCard, prevId, false, curFavs.has(prevId), nextEdits.lookStrength);
          syncCardBadge(card, look.id, true, curFavs.has(look.id), nextEdits.lookStrength);
        }
      });
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          card.click();
        }
      });

      frag.appendChild(card);
      mountedCards.push({ look, img, card });
    }

    if (cachedCat === 'favs' && looks.length <= 1) {
      const hint = document.createElement('p');
      hint.className = 'oms-looks-empty';
      hint.textContent = 'Tap any selected look to star favourites here.';
      frag.appendChild(hint);
    }

    grid.appendChild(frag);
    hydrateThumbs();
  };

  renderCats();
  renderGrid();

  return {
    el,
    hydrateThumbs,
    refresh() {
      renderCats();
      renderGrid();
    },
    syncSelection() {
      const edits = cb.getEdits();
      const favs = new Set(cb.getFavouriteLookIds());
      for (const { look, card } of mountedCards) {
        syncCardBadge(card, look.id, edits.lookId === look.id, favs.has(look.id), edits.lookStrength);
      }
    },
    dispose() {
      renderGen++;
      observer?.disconnect();
      observer = null;
      pending.clear();
      mountedCards = [];
      cardById.clear();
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
