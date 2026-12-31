import { decodeBlobToDisplay } from '../../engine/decoder.ts';
import { clamp, computeColorCopyFromPixels, createDefaultColorCopy } from '../../engine/edit-math.ts';
import { getPhotoOriginalBlob, getPhotoThumbUrl } from '../../engine/library-store.ts';
import type { ColorCopyGrade, EditState, PhotoRecord } from '../../engine/types.ts';
import { ICONS } from '../icons.ts';
import { DIAL_MAJOR_PX, createHorizontalWheel } from '../tactile-dial.ts';

export interface ColorMatchSummary {
  shadowSwatch: string;
  midSwatch: string;
  highSwatch: string;
  contrastLabel: string;
  satLabel: string;
}

function formatSignedInt(val: number): string {
  const rounded = Math.round(val);
  if (rounded === 0) return '0';
  return `${rounded > 0 ? '+' : ''}${rounded}`;
}

function shiftToSwatch(shift: [number, number, number], baseLuma: number, amt: number): string {
  if (amt <= 0) return 'rgb(120, 122, 130)';
  const r = clamp(Math.round(baseLuma + shift[0] * 255 * 2.2 * amt), 18, 245);
  const g = clamp(Math.round(baseLuma + shift[1] * 255 * 2.2 * amt), 18, 245);
  const b = clamp(Math.round(baseLuma + shift[2] * 255 * 2.2 * amt), 18, 245);
  return `rgb(${r}, ${g}, ${b})`;
}

export function formatColorMatchSummary(cc: ColorCopyGrade): ColorMatchSummary {
  const amt = cc.active ? clamp(cc.strength / 100, 0, 1) : 0;
  return {
    shadowSwatch: shiftToSwatch(cc.shadowShift, 92, amt),
    midSwatch: shiftToSwatch(cc.midShift, 134, amt),
    highSwatch: shiftToSwatch(cc.highlightShift, 186, amt),
    contrastLabel: formatSignedInt(cc.contrastDelta * 200 * amt),
    satLabel: formatSignedInt(cc.saturationDelta * 100 * amt),
  };
}

export interface ColorMatchPanelCallbacks {
  currentPhotoId: string;
  getEdits: () => EditState;
  getLibrary: () => PhotoRecord[];
  onChange: (grade: ColorCopyGrade, commitLabel?: string) => void;
  onNotify?: (msg: string) => void;
}

export interface ColorMatchPanelHandle {
  el: HTMLElement;
  syncValues: () => void;
  dispose: () => void;
}

// Preserves uploaded device photo thumbnails across tab switches within the session.
const customThumbByName = new Map<string, string>();

function makeThumbDataUrl(src: HTMLCanvasElement | ImageBitmap, maxEdge = 128): {
  pixels: Uint8ClampedArray;
  dataUrl: string;
} | null {
  const w0 = src.width || 1;
  const h0 = src.height || 1;
  const sc = Math.min(1, maxEdge / Math.max(w0, h0));
  const w = Math.max(1, Math.round(w0 * sc));
  const h = Math.max(1, Math.round(h0 * sc));
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(src, 0, 0, w, h);
  const pixels = ctx.getImageData(0, 0, w, h).data;
  const dataUrl = cv.toDataURL('image/jpeg', 0.8);
  return { pixels, dataUrl };
}

function cleanFileLabel(name: string): string {
  const base = name.replace(/\.[^.]+$/, '').trim() || 'My photo';
  return base.length > 22 ? `${base.slice(0, 20).trim()}…` : base;
}

export function createColorMatchPanel(cb: ColorMatchPanelCallbacks): ColorMatchPanelHandle {
  const el = document.createElement('div');
  el.className = 'oms-cc-panel';

  const fileInput = document.createElement('input');
  fileInput.type = 'file';
  fileInput.accept = 'image/*,.heic,.heif,.avif,.dng,.cr2,.nef,.arw,.raf,.orf,.rw2';
  fileInput.hidden = true;

  const strip = document.createElement('div');
  strip.className = 'oms-cc-strip no-scrollbar oms-fade-on-scrub';

  const sigRow = document.createElement('div');
  sigRow.className = 'oms-cc-sig oms-fade-on-scrub';

  const buildSigCell = (label: string, kind: 'swatch' | 'num') => {
    const cell = document.createElement('div');
    cell.className = 'oms-cc-sig-cell';
    let dotEl: HTMLSpanElement | null = null;
    let valEl: HTMLElement | null = null;
    if (kind === 'swatch') {
      dotEl = document.createElement('span');
      dotEl.className = 'oms-cc-sig-dot';
      cell.appendChild(dotEl);
    } else {
      valEl = document.createElement('strong');
      valEl.className = 'tabular-nums';
      cell.appendChild(valEl);
    }
    const lbl = document.createElement('span');
    lbl.textContent = label;
    cell.appendChild(lbl);
    return { cell, dotEl, valEl };
  };

  const sCell = buildSigCell('Shadows', 'swatch');
  const mCell = buildSigCell('Midtones', 'swatch');
  const hCell = buildSigCell('Highlights', 'swatch');
  const cCell = buildSigCell('Contrast', 'num');
  const satCell = buildSigCell('Sat', 'num');
  sigRow.append(sCell.cell, mCell.cell, hCell.cell, cCell.cell, satCell.cell);

  const dialWrap = document.createElement('div');
  dialWrap.className = 'oms-cc-dial-wrap';

  const strengthWheel = createHorizontalWheel({
    label: 'Match',
    icon: ICONS.pipette,
    dotColor: '#F7F5F0',
    min: 0,
    max: 100,
    step: 5,
    defaultValue: 75,
    value: cb.getEdits().colorCopy.strength,
    displayScale: 1,
    tickStep: 20,
    minorTicks: 1,
    majorPx: DIAL_MAJOR_PX.horizontal,
    signed: false,
    format: (v) => `${Math.round(v)}%`,
    formatTick: (dv) => `${Math.round(dv)}`,
    onInput: (v) => {
      const cur = cb.getEdits().colorCopy;
      if (!cur.active) return;
      cb.onChange({ ...cur, strength: v });
      syncReadouts();
    },
    onCommit: (v) => {
      const cur = cb.getEdits().colorCopy;
      if (!cur.active) return;
      cb.onChange({ ...cur, strength: v }, `Color Match ${Math.round(v)}%`);
      syncReadouts();
    },
  });
  dialWrap.appendChild(strengthWheel.el);

  const hint = document.createElement('p');
  hint.className = 'oms-cc-hint oms-fade-on-scrub';

  let disposed = false;

  const applyBlobMatch = async (
    blob: Blob,
    sourceName: string,
    opts?: { isHeif?: boolean; storeCustomThumb?: boolean },
  ) => {
    try {
      const decoded = await decodeBlobToDisplay(blob, sourceName, { isHeif: opts?.isHeif });
      const sampled = makeThumbDataUrl(decoded.image, 128);
      if ('close' in decoded.image && typeof decoded.image.close === 'function') {
        decoded.image.close();
      }
      if (!sampled || disposed) return;
      if (opts?.storeCustomThumb) {
        customThumbByName.set(sourceName, sampled.dataUrl);
      }
      const computed = computeColorCopyFromPixels(sampled.pixels, sourceName);
      const cur = cb.getEdits().colorCopy;
      const next: ColorCopyGrade = {
        ...computed,
        strength: cur.active ? cur.strength : 75,
      };
      cb.onChange(next, `Color Match: ${sourceName}`);
      renderStrip();
      syncReadouts();
      cb.onNotify?.(`Matched "${sourceName}"`);
    } catch (err) {
      if (!disposed) {
        cb.onNotify?.(err instanceof Error ? err.message : 'Could not read reference photo');
      }
    }
  };

  fileInput.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (!file) return;
    const isHeif = /\.(heic|heif)$/i.test(file.name) || /image\/hei[cf]/i.test(file.type);
    void applyBlobMatch(file, cleanFileLabel(file.name), { isHeif, storeCustomThumb: true });
  });

  const getCandidates = () =>
    cb
      .getLibrary()
      .filter((p) => !p.trashedAt && p.id !== cb.currentPhotoId)
      .sort((a, b) => Number(Boolean(a.isSample)) - Number(Boolean(b.isSample)));

  const renderStrip = () => {
    strip.innerHTML = '';
    const cc = cb.getEdits().colorCopy;
    const candidates = getCandidates();

    // 1. Off tile
    const offBtn = document.createElement('button');
    offBtn.type = 'button';
    offBtn.className = `oms-cc-tile oms-cc-act${!cc.active ? ' is-sel' : ''}`;
    offBtn.dataset.ccOff = '1';
    offBtn.innerHTML = `<span class="oms-cc-act-box">${ICONS.x}</span><span class="oms-cc-nm">Off</span>`;
    offBtn.addEventListener('click', () => {
      if (!cb.getEdits().colorCopy.active) return;
      cb.onChange(createDefaultColorCopy(), 'Cleared Color Match');
      renderStrip();
      syncReadouts();
    });
    strip.appendChild(offBtn);

    // 2. Upload any photo from device ("My photo")
    const upBtn = document.createElement('button');
    upBtn.type = 'button';
    upBtn.className = 'oms-cc-tile oms-cc-upload';
    upBtn.dataset.ccUpload = '1';
    upBtn.innerHTML = `<span class="oms-cc-act-box">${ICONS.plus}</span><span class="oms-cc-nm">My photo</span>`;
    upBtn.addEventListener('click', () => fileInput.click());
    strip.appendChild(upBtn);

    // 3. Active custom uploaded photo tile (if not matching a library photo name)
    const matchesLibrary = candidates.some((p) => p.name === cc.sourceName);
    if (cc.active && cc.sourceName && !matchesLibrary) {
      const custBtn = document.createElement('button');
      custBtn.type = 'button';
      custBtn.className = 'oms-cc-tile is-sel';
      custBtn.dataset.ccCustom = '1';
      const thumbUrl = customThumbByName.get(cc.sourceName);
      if (thumbUrl) {
        const img = document.createElement('img');
        img.src = thumbUrl;
        img.alt = cc.sourceName;
        custBtn.appendChild(img);
      } else {
        const box = document.createElement('span');
        box.className = 'oms-cc-act-box';
        box.innerHTML = ICONS.pipette;
        custBtn.appendChild(box);
      }
      const nm = document.createElement('span');
      nm.className = 'oms-cc-nm';
      nm.textContent = cc.sourceName;
      custBtn.appendChild(nm);
      custBtn.addEventListener('click', () => fileInput.click());
      strip.appendChild(custBtn);
    }

    // 4. Library reference photos (user photos first, then built-in samples)
    for (const p of candidates) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `oms-cc-tile${cc.active && cc.sourceName === p.name ? ' is-sel' : ''}`;
      btn.dataset.ccPhoto = p.id;
      const img = document.createElement('img');
      img.alt = p.name;
      if (p.isSample && p.sampleUrl) {
        img.src = p.sampleUrl;
      } else {
        void getPhotoThumbUrl(p).then((u) => {
          if (u && !disposed) img.src = u;
        });
      }
      const nm = document.createElement('span');
      nm.className = 'oms-cc-nm';
      nm.textContent = p.name;
      btn.append(img, nm);
      btn.addEventListener('click', () => {
        void getPhotoOriginalBlob(p)
          .then((blob) => applyBlobMatch(blob, p.name, { isHeif: p.isHeif }))
          .catch(() => cb.onNotify?.('Could not read library photo'));
      });
      strip.appendChild(btn);
    }
  };

  const syncReadouts = () => {
    const cc = cb.getEdits().colorCopy;
    const sum = formatColorMatchSummary(cc);
    sigRow.classList.toggle('is-off', !cc.active);
    if (sCell.dotEl) sCell.dotEl.style.background = sum.shadowSwatch;
    if (mCell.dotEl) mCell.dotEl.style.background = sum.midSwatch;
    if (hCell.dotEl) hCell.dotEl.style.background = sum.highSwatch;
    if (cCell.valEl) cCell.valEl.textContent = sum.contrastLabel;
    if (satCell.valEl) satCell.valEl.textContent = sum.satLabel;

    dialWrap.classList.toggle('is-disabled', !cc.active);
    strengthWheel.setValue(cc.strength);

    hint.textContent = cc.active
      ? `Layered on top of Wheels, Contrast & Saturation from "${cc.sourceName}".`
      : 'Pick a photo from your device or library to match its tonal & color signature.';
  };

  el.append(fileInput, strip, sigRow, dialWrap, hint);
  renderStrip();
  syncReadouts();

  return {
    el,
    syncValues() {
      renderStrip();
      syncReadouts();
    },
    dispose() {
      disposed = true;
    },
  };
}
