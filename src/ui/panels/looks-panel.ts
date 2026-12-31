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
import { hapticTap } from '../haptics.ts';
import { ICONS } from '../icons.ts';
import { createHorizontalWheel, fmtDialValue } from '../tactile-dial.ts';

// Heart icon placed directly beside All per user request.
const CAT_TABS: readonly { id: LookFilterTab; label: string; iconOnly?: boolean }[] = [
  { id: 'all', label: 'All' },
  { id: 'favs', label: 'Favourites', iconOnly: true },
  { id: 'dehancer', label: 'Lab' },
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
  onStrengthInput: (val: number) => void;
  onStrengthCommit: (look: FilmLook, val: number) => void;
  onImportPreset: () => void;
  onSaveRecipe: (name: string) => void;
  onToggleFavouriteLook: (id: string) => void;
  onDeleteUserLook: (id: string) => void;
  /** Compact mode keeps header lean inside desktop persistent top rail. */
  variant?: 'mobile' | 'desktop';
  initialCollapsed?: boolean;
  onToggleCollapsed?: (collapsed: boolean) => void;
}

export interface LooksPanelHandle {
  el: HTMLElement;
  hydrateThumbs: () => void;
  refresh: () => void;
  syncSelection: () => void;
  dispose: () => void;
}

let cachedCat: LookFilterTab = 'all';

export function resolveCategoryForLook(
  lookId: string,
  currentCat: LookFilterTab,
  userLooks: readonly FilmLook[],
  favouriteIds: readonly string[],
): LookFilterTab {
  if (!lookId || lookId === 'original') return currentCat;
  if (filterLooks(currentCat, userLooks, favouriteIds).some((l) => l.id === lookId)) {
    return currentCat;
  }
  const look = getLookById(lookId, userLooks);
  if (look.id === 'original') return currentCat;
  if (look.isUser) return 'custom';
  if (look.category === 'dehancer') return 'dehancer';
  return look.category;
}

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

export function createLooksPanel(cb: LooksPanelCallbacks): LooksPanelHandle {
  const el = document.createElement('div');
  el.className = `oms-looks-panel${cb.variant === 'desktop' ? ' is-desktop' : ''}`;

  const isDesktopVariant = cb.variant === 'desktop';
  let collapsed = isDesktopVariant && Boolean(cb.initialCollapsed);
  let strengthOpen = false;

  // Header row: Look name + spec + fav/delete/strength badge, OR inline Strength wheel!
  const headerBar = document.createElement('div');
  headerBar.className = 'oms-film-head';

  const infoWrap = document.createElement('div');
  infoWrap.className = 'oms-film-head-info oms-fade-on-scrub';

  const titleWrap = document.createElement('div');
  titleWrap.className = 'oms-film-title-wrap';
  let miniThumb: HTMLSpanElement | null = null;
  let miniThumbImg: HTMLImageElement | null = null;
  if (isDesktopVariant) {
    miniThumb = document.createElement('span');
    miniThumb.className = 'oms-film-mini-thumb';
    miniThumb.setAttribute('aria-hidden', 'true');
    miniThumb.hidden = !collapsed;
    miniThumbImg = document.createElement('img');
    miniThumbImg.className = 'oms-film-mini-img';
    miniThumbImg.alt = '';
    miniThumbImg.decoding = 'async';
    miniThumb.appendChild(miniThumbImg);
    titleWrap.appendChild(miniThumb);
  }
  const titleEl = document.createElement('span');
  titleEl.className = 'oms-film-title';
  const specEl = document.createElement('span');
  specEl.className = 'oms-film-spec';
  titleWrap.append(titleEl, specEl);

  const headActs = document.createElement('div');
  headActs.className = 'oms-film-head-acts';

  const delBtn = document.createElement('button');
  delBtn.type = 'button';
  delBtn.className = 'oms-circle-icon-btn oms-danger';
  delBtn.setAttribute('aria-label', 'Delete custom look');
  delBtn.innerHTML = ICONS.trash;
  delBtn.hidden = true;

  const favBtn = document.createElement('button');
  favBtn.type = 'button';
  favBtn.className = 'oms-circle-icon-btn';
  favBtn.setAttribute('aria-label', 'Toggle favourite look');
  favBtn.hidden = true;

  const strengthChip = document.createElement('button');
  strengthChip.type = 'button';
  strengthChip.className = 'oms-film-strength-chip tabular-nums';
  strengthChip.setAttribute('aria-label', 'Adjust look strength');
  strengthChip.hidden = true;

  headActs.append(delBtn, favBtn, strengthChip);
  infoWrap.append(titleWrap, headActs);

  const strengthRow = document.createElement('div');
  strengthRow.className = 'oms-film-strength-row';
  strengthRow.hidden = true;

  const strengthWheel = createHorizontalWheel({
    label: 'Strength',
    icon: ICONS.filmFrame,
    dotColor: '#D68854',
    min: 0,
    max: 100,
    step: 5,
    defaultValue: 85,
    value: cb.getEdits().lookStrength,
    displayScale: 1,
    tickStep: 20,
    minorTicks: 1,
    majorPx: 38,
    signed: false,
    format: (v) => fmtDialValue(v, 1, false),
    onInput: (val) => {
      cb.onStrengthInput(val);
      const id = cb.getEdits().lookId;
      const c = cardById.get(id);
      if (c) {
        const em = c.querySelector('.oms-look-sel-ov em');
        if (em) em.textContent = fmtDialValue(val, 1, false);
      }
      strengthChip.innerHTML = `${ICONS.strengthKnob}<span>${fmtDialValue(val, 1, false)}</span>`;
    },
    onCommit: (val) => {
      const look = getLookById(cb.getEdits().lookId, cb.getUserLooks());
      cb.onStrengthCommit(look, val);
    },
  });

  // Clicking the Strength icon/label closes the inline wheel back to the look title row.
  const strengthMeta = strengthWheel.el.querySelector('.oms-hwheel-meta');
  if (strengthMeta) {
    strengthMeta.classList.add('is-clickable');
    strengthMeta.setAttribute('role', 'button');
    strengthMeta.setAttribute('title', 'Show look details');
    strengthMeta.addEventListener('click', () => {
      strengthOpen = false;
      syncHeader();
    });
  }
  strengthRow.appendChild(strengthWheel.el);

  let collapseBtn: HTMLButtonElement | null = null;
  let collapsibleWrap: HTMLDivElement | null = null;
  if (isDesktopVariant) {
    collapseBtn = document.createElement('button');
    collapseBtn.type = 'button';
    collapseBtn.className = 'oms-circle-icon-btn oms-looks-collapse-btn oms-fade-on-scrub';
    collapseBtn.setAttribute('data-looks-collapse', '');
    collapseBtn.innerHTML = ICONS.chevronDown;
    headerBar.append(infoWrap, strengthRow, collapseBtn);
  } else {
    headerBar.append(infoWrap, strengthRow);
  }

  const catsRow = document.createElement('div');
  catsRow.className = 'oms-cat-row no-scrollbar oms-fade-on-scrub';
  catsRow.setAttribute('role', 'tablist');

  const saveForm = document.createElement('form');
  saveForm.className = 'oms-save-look-form oms-fade-on-scrub';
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
    syncHeader();
  });

  const stripRow = document.createElement('div');
  stripRow.className = 'oms-film-strip-row oms-fade-on-scrub';
  const grid = document.createElement('div');
  grid.className = 'oms-looks-grid no-scrollbar';
  stripRow.append(grid);

  // Desktop persistent rail places collapsible Summary Header ALWAYS at top, above Categories -> Grid.
  if (isDesktopVariant) {
    collapsibleWrap = document.createElement('div');
    collapsibleWrap.className = 'oms-looks-collapsible';
    collapsibleWrap.append(catsRow, saveForm, stripRow);
    el.append(headerBar, collapsibleWrap);
  } else {
    el.append(catsRow, saveForm, headerBar, stripRow);
  }

  let renderGen = 0;
  let disposed = false;
  let observer: IntersectionObserver | null = null;
  let pending = new Map<Element, { look: FilmLook; img: HTMLImageElement; card: HTMLElement }>();
  let mountedCards: { look: FilmLook; img: HTMLImageElement; card: HTMLElement }[] = [];
  const cardById = new Map<string, HTMLElement>();

  const scrollSelectedLookIntoView = () => {
    const id = cb.getEdits().lookId;
    if (!id || id === 'original') return;
    requestAnimationFrame(() => {
      if (disposed) return;
      const activeCatBtn = catsRow.querySelector<HTMLElement>('.oms-cat-tab.is-active');
      if (activeCatBtn && catsRow.scrollWidth > catsRow.clientWidth + 2) {
        catsRow.scrollLeft = Math.max(
          0,
          activeCatBtn.offsetLeft - (catsRow.clientWidth - activeCatBtn.offsetWidth) / 2,
        );
      }
      const selCard = cardById.get(id);
      if (!selCard) return;
      if (isDesktopVariant) {
        grid.scrollTop = Math.max(
          0,
          selCard.offsetTop - (grid.clientHeight - selCard.offsetHeight) / 2,
        );
      } else {
        grid.scrollLeft = Math.max(
          0,
          selCard.offsetLeft - (grid.clientWidth - selCard.offsetWidth) / 2,
        );
      }
    });
  };

  const syncHeader = () => {
    const edits = cb.getEdits();
    const look = getLookById(edits.lookId, cb.getUserLooks());
    const isOrig = look.id === 'original';
    if (isOrig) strengthOpen = false;

    infoWrap.hidden = strengthOpen && !isOrig;
    strengthRow.hidden = !(strengthOpen && !isOrig);

    titleEl.textContent = look.shortName;
    if (isDesktopVariant) {
      specEl.textContent = isOrig ? 'LOOKS' : (look.stockSpec || look.category.toUpperCase());
      specEl.hidden = false;
    } else {
      specEl.textContent = isOrig ? '' : (look.stockSpec || look.category.toUpperCase());
      specEl.hidden = isOrig;
    }

    const isFav = cb.getFavouriteLookIds().includes(look.id);
    favBtn.hidden = isOrig;
    favBtn.classList.toggle('is-fav', isFav);
    favBtn.innerHTML = isFav ? ICONS.heartFill : ICONS.heart;

    delBtn.hidden = isOrig || !look.isUser;
    strengthChip.hidden = isOrig;
    if (!isOrig) {
      strengthChip.innerHTML = `${ICONS.strengthKnob}<span>${fmtDialValue(edits.lookStrength, 1, false)}</span>`;
      strengthWheel.setValue(edits.lookStrength);
    }
    syncMiniThumb();
  };

  favBtn.addEventListener('click', () => {
    const id = cb.getEdits().lookId;
    if (id === 'original') return;
    cb.onToggleFavouriteLook(id);
    syncHeader();
    syncCardSelectionOnly();
  });

  delBtn.addEventListener('click', () => {
    const look = getLookById(cb.getEdits().lookId, cb.getUserLooks());
    if (!look.isUser) return;
    strengthOpen = false;
    cb.onDeleteUserLook(look.id);
    renderGrid();
    syncHeader();
  });

  strengthChip.addEventListener('click', () => {
    if (cb.getEdits().lookId === 'original') return;
    strengthOpen = !strengthOpen;
    syncHeader();
  });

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
      ov.innerHTML = `${ICONS.slidersTiny}<em>${fmtDialValue(strength, 1, false)}</em>`;
      thumb.appendChild(ov);
    } else if (lookId !== 'original' && isFav) {
      const badge = document.createElement('span');
      badge.className = 'oms-look-fav-dot';
      badge.innerHTML = ICONS.heartFill;
      thumb.appendChild(badge);
    }
  };

  const syncCardSelectionOnly = () => {
    const edits = cb.getEdits();
    const favs = new Set(cb.getFavouriteLookIds());
    for (const { look, card } of mountedCards) {
      syncCardBadge(card, look.id, edits.lookId === look.id, favs.has(look.id), edits.lookStrength);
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
        hapticTap();
        cachedCat = tab.id;
        saveForm.hidden = true;
        renderCats();
        renderGrid();
      });
      catsRow.appendChild(b);
    }
  };

  const computeLookThumbUrl = async (
    look: FilmLook,
    base: { w: number; h: number; px: Uint8ClampedArray },
  ): Promise<string | null> => {
    const hit = thumbUrlCache.get(look.id);
    if (hit) return hit;
    if (look.id === 'original') {
      const origUrl = encodeThumbDataUrl(base.w, base.h, base.px);
      if (origUrl) thumbUrlCache.set('original', origUrl);
      return origUrl || null;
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

        const out = applyRecipeToThumbPixels(base.px, recipe, {
          baseLut,
          isChemBase,
          printLut,
          printMix,
        });
        const url = encodeThumbDataUrl(base.w, base.h, out);
        if (url) {
          thumbUrlCache.set(look.id, url);
          return url;
        }
        return null;
      }

      const lut = await loadLookLut(look);
      if (lut) {
        const out = applyLutToThumbPixels(base.px, lut);
        const url = encodeThumbDataUrl(base.w, base.h, out);
        if (url) {
          thumbUrlCache.set(look.id, url);
          return url;
        }
      }
    } catch {
      // ignore missing/failed thumb render silently
    }
    return null;
  };

  function syncMiniThumb(): void {
    if (!isDesktopVariant || !miniThumb || !miniThumbImg) return;
    miniThumb.hidden = !collapsed;
    if (!collapsed) return;
    const edits = cb.getEdits();
    const look = getLookById(edits.lookId, cb.getUserLooks());
    const hit = thumbUrlCache.get(look.id);
    if (hit) {
      miniThumbImg.src = hit;
      miniThumb.classList.add('is-ready');
      return;
    }
    const base = ensureSharedThumbBase(cb.getThumbSource());
    if (!base) {
      miniThumbImg.removeAttribute('src');
      miniThumb.classList.remove('is-ready');
      return;
    }
    if (look.id === 'original') {
      const origUrl = encodeThumbDataUrl(base.w, base.h, base.px);
      if (origUrl) {
        thumbUrlCache.set('original', origUrl);
        miniThumbImg.src = origUrl;
        miniThumb.classList.add('is-ready');
      }
      return;
    }
    const requestedId = look.id;
    void computeLookThumbUrl(look, base).then((url) => {
      if (!url || !miniThumb || !miniThumbImg) return;
      if (cb.getEdits().lookId !== requestedId) return;
      miniThumbImg.src = url;
      miniThumb.classList.add('is-ready');
    });
  }

  const renderThumbJob = async (
    look: FilmLook,
    img: HTMLImageElement,
    card: HTMLElement,
    base: { w: number; h: number; px: Uint8ClampedArray },
    gen: number,
  ) => {
    if (gen !== renderGen || card.classList.contains('is-ready')) return;
    const url = await computeLookThumbUrl(look, base);
    if (!url || gen !== renderGen || card.classList.contains('is-ready')) return;
    img.src = url;
    card.classList.add('is-ready');
    if (isDesktopVariant && cb.getEdits().lookId === look.id) syncMiniThumb();
  };

  const hydrateThumbs = () => {
    const base = ensureSharedThumbBase(cb.getThumbSource());
    if (!base) return;
    syncMiniThumb();
    const gen = ++renderGen;
    observer?.disconnect();
    observer = null;
    pending.clear();

    const isDesktop = cb.variant === 'desktop' || (typeof window !== 'undefined' && window.innerWidth >= 1024);
    const ioRoot = isDesktop
      ? (cb.getScrollRoot?.() ?? grid)
      : grid;
    const eagerLimit = isDesktop ? 16 : 6;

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

    const activeLookId = cb.getEdits().lookId;
    const selIdx = activeLookId && activeLookId !== 'original'
      ? mountedCards.findIndex((j) => j.look.id === activeLookId)
      : -1;
    if (selIdx > 0) {
      for (const offset of [0, -1, 1, -2, 2, 3]) {
        const idx = selIdx + offset;
        if (idx < 0 || idx >= mountedCards.length) continue;
        const job = mountedCards[idx];
        if (job.look.id === 'original' || job.card.classList.contains('is-ready')) continue;
        const cachedUrl = thumbUrlCache.get(job.look.id);
        if (cachedUrl) {
          job.img.src = cachedUrl;
          job.card.classList.add('is-ready');
        } else {
          enqueue(job);
        }
      }
    }

    let eagerCount = 0;
    for (const job of mountedCards) {
      if (job.card.classList.contains('is-ready') || queued.has(job.look.id)) continue;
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

    for (const look of looks) {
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
        hapticTap();
        const curEdits = cb.getEdits();
        if (curEdits.lookId === 'original' && look.id === 'original') return;
        if (curEdits.lookId === look.id && look.id !== 'original') {
          strengthOpen = !strengthOpen;
          syncHeader();
        } else {
          const prevId = curEdits.lookId;
          strengthOpen = false;
          cb.onSelectLook(look);
          const nextEdits = cb.getEdits();
          const curFavs = new Set(cb.getFavouriteLookIds());
          const prevCard = cardById.get(prevId);
          if (prevCard) syncCardBadge(prevCard, prevId, false, curFavs.has(prevId), nextEdits.lookStrength);
          syncCardBadge(card, look.id, true, curFavs.has(look.id), nextEdits.lookStrength);
          syncHeader();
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
      hint.textContent = 'Select any look and tap the heart to pin favourites here.';
      frag.appendChild(hint);
    }

    grid.appendChild(frag);
    hydrateThumbs();
  };

  const setCollapsed = (next: boolean, notify: boolean) => {
    if (!isDesktopVariant || !collapseBtn || !collapsibleWrap) return;
    const wasCollapsed = collapsed;
    collapsed = next;
    el.classList.toggle('is-collapsed', collapsed);
    collapsibleWrap.hidden = collapsed;
    collapseBtn.classList.toggle('is-expanded', !collapsed);
    collapseBtn.setAttribute('aria-expanded', String(!collapsed));
    const label = collapsed ? 'Expand Looks' : 'Collapse Looks';
    collapseBtn.setAttribute('aria-label', label);
    collapseBtn.title = label;
    titleWrap.title = label;
    syncMiniThumb();
    if (!collapsed && wasCollapsed) {
      hydrateThumbs();
      scrollSelectedLookIntoView();
    }
    if (notify) cb.onToggleCollapsed?.(collapsed);
  };

  if (isDesktopVariant && collapseBtn) {
    collapseBtn.addEventListener('click', () => {
      hapticTap();
      setCollapsed(!collapsed, true);
    });
    titleWrap.addEventListener('click', () => {
      hapticTap();
      setCollapsed(!collapsed, true);
    });
  }

  const initialActiveLook = cb.getEdits().lookId;
  if (initialActiveLook && initialActiveLook !== 'original') {
    cachedCat = resolveCategoryForLook(
      initialActiveLook,
      cachedCat,
      cb.getUserLooks(),
      cb.getFavouriteLookIds(),
    );
  }

  renderCats();
  renderGrid();
  syncHeader();
  if (isDesktopVariant) setCollapsed(collapsed, false);
  if (!collapsed) scrollSelectedLookIntoView();

  return {
    el,
    hydrateThumbs,
    refresh() {
      renderCats();
      renderGrid();
      syncHeader();
    },
    syncSelection() {
      syncCardSelectionOnly();
      syncHeader();
    },
    dispose() {
      disposed = true;
      renderGen++;
      observer?.disconnect();
      observer = null;
      pending.clear();
      mountedCards = [];
      cardById.clear();
    },
  };
}
