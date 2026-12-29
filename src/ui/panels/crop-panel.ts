import { constrainCropRect, getAspectRatioValue, getOrientedDimensions, isCropModified } from '../../engine/edit-math.ts';
import type { AspectRatioId, CropState, EditState, GridType } from '../../engine/types.ts';
import { ICONS } from '../icons.ts';
import { createHorizontalWheel } from '../tactile-dial.ts';

const ASPECT_ITEMS: readonly { id: AspectRatioId; label: string; icon: string }[] = [
  { id: 'as-shot', label: 'Original', icon: ICONS.aspectOrig },
  { id: 'free', label: 'Free', icon: ICONS.aspectFree },
  { id: '1:1', label: '1:1', icon: ICONS.aspect11 },
  { id: '4:5', label: '4:5', icon: ICONS.aspect45 },
  { id: '3:2', label: '3:2', icon: ICONS.aspect32 },
  { id: '4:3', label: '4:3', icon: ICONS.aspect43 },
  { id: '16:9', label: '16:9', icon: ICONS.aspect169 },
];

const GRID_ORDER: readonly GridType[] = ['thirds', 'golden', 'center', 'off'];
const GRID_LABELS: Record<GridType, string> = {
  thirds: 'Thirds',
  golden: 'Golden',
  center: 'Cross',
  off: 'Grid off',
};

export interface CropPanelHandle {
  el: HTMLElement;
  syncValues: () => void;
}

/**
 * Modeless Crop panel matching D Crop mockup:
 * Row 1: scrollable aspect ratio icon buttons + Rotate / Flip / Grid / Reset.
 * Row 2: recessed horizontal Straighten wheel (-20°..+20°, auto-inscribed zoom).
 */
export function createCropPanel(
  imgW: number,
  imgH: number,
  getEdits: () => EditState,
  onCropChange: (next: CropState, commitLabel?: string) => void,
): CropPanelHandle {
  const el = document.createElement('div');
  el.className = 'oms-tool-panel oms-crop-panel';

  const row = document.createElement('div');
  row.className = 'oms-crop-strip no-scrollbar oms-fade-on-scrub';

  const aspectBtns = new Map<AspectRatioId, HTMLButtonElement>();
  const applyRatioUpdate = (patch: Partial<CropState>, commitLabel: string) => {
    const cur = getEdits().crop;
    const next: CropState = { ...cur, ...patch, rect: { ...(patch.rect ?? cur.rect) } };
    const { width: ow, height: oh } = getOrientedDimensions(imgW, imgH, next.rotation);
    const ar = getAspectRatioValue(next.aspectRatio, next.orientation, ow, oh);
    if (ar && (patch.aspectRatio || patch.orientation || patch.rotation !== undefined)) {
      next.rect = constrainCropRect({ x: 0, y: 0, width: 1, height: 1 }, ar, ow, oh);
    }
    onCropChange(next, commitLabel);
    syncUi();
  };

  for (const item of ASPECT_ITEMS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'oms-crop-chip';
    b.dataset.cropAr = item.id;
    b.innerHTML = `<span class="oms-crop-chip-ic">${item.icon}</span><span class="oms-crop-chip-lbl">${item.label}</span>`;
    b.addEventListener('click', () => {
      const cur = getEdits().crop;
      if (cur.aspectRatio === item.id && item.id !== 'free' && item.id !== '1:1' && item.id !== 'as-shot') {
        const nextOrient = cur.orientation === 'landscape' ? 'portrait' : 'landscape';
        applyRatioUpdate({ orientation: nextOrient }, `Crop ${item.label} (${nextOrient})`);
      } else {
        applyRatioUpdate({ aspectRatio: item.id }, `Crop ${item.label}`);
      }
    });
    row.appendChild(b);
    aspectBtns.set(item.id, b);
  }

  const sep = document.createElement('span');
  sep.className = 'oms-crop-sep';
  sep.setAttribute('aria-hidden', 'true');
  row.appendChild(sep);

  const rotBtn = document.createElement('button');
  rotBtn.type = 'button';
  rotBtn.className = 'oms-crop-chip';
  rotBtn.dataset.ca = 'rotate';
  rotBtn.innerHTML = `<span class="oms-crop-chip-ic">${ICONS.rotate}</span><span class="oms-crop-chip-lbl">Rotate</span>`;
  rotBtn.addEventListener('click', () => {
    const cur = getEdits().crop;
    const nextRot = ((cur.rotation + 90) % 360) as 0 | 90 | 180 | 270;
    applyRatioUpdate({ rotation: nextRot, rect: { x: 0, y: 0, width: 1, height: 1 } }, `Rotate ${nextRot}°`);
  });

  const flipHBtn = document.createElement('button');
  flipHBtn.type = 'button';
  flipHBtn.className = 'oms-crop-chip';
  flipHBtn.dataset.ca = 'flipX';
  flipHBtn.innerHTML = `<span class="oms-crop-chip-ic">${ICONS.flipH}</span><span class="oms-crop-chip-lbl">Flip</span>`;
  flipHBtn.addEventListener('click', () => {
    const cur = getEdits().crop;
    onCropChange({ ...cur, flipX: !cur.flipX }, cur.flipX ? 'Unflip H' : 'Flip H');
    syncUi();
  });

  const flipVBtn = document.createElement('button');
  flipVBtn.type = 'button';
  flipVBtn.className = 'oms-crop-chip';
  flipVBtn.dataset.ca = 'flipY';
  flipVBtn.innerHTML = `<span class="oms-crop-chip-ic">${ICONS.flipV}</span><span class="oms-crop-chip-lbl">Flip V</span>`;
  flipVBtn.addEventListener('click', () => {
    const cur = getEdits().crop;
    onCropChange({ ...cur, flipY: !cur.flipY }, cur.flipY ? 'Unflip V' : 'Flip V');
    syncUi();
  });

  const gridBtn = document.createElement('button');
  gridBtn.type = 'button';
  gridBtn.className = 'oms-crop-chip';
  gridBtn.dataset.ca = 'grid';
  gridBtn.innerHTML = `<span class="oms-crop-chip-ic">${ICONS.gridIcon}</span><span class="oms-crop-chip-lbl">Thirds</span>`;
  gridBtn.addEventListener('click', () => {
    const cur = getEdits().crop;
    const idx = GRID_ORDER.indexOf(cur.grid);
    const nextGrid = GRID_ORDER[(idx + 1) % GRID_ORDER.length];
    onCropChange({ ...cur, grid: nextGrid });
    syncUi();
  });

  const resetBtn = document.createElement('button');
  resetBtn.type = 'button';
  resetBtn.className = 'oms-crop-chip oms-danger';
  resetBtn.dataset.ca = 'reset';
  resetBtn.innerHTML = `<span class="oms-crop-chip-ic">${ICONS.reset}</span><span class="oms-crop-chip-lbl">Reset</span>`;
  resetBtn.addEventListener('click', () => {
    const orientation = imgW >= imgH ? 'landscape' : 'portrait';
    onCropChange(
      {
        rect: { x: 0, y: 0, width: 1, height: 1 },
        aspectRatio: 'as-shot',
        orientation,
        grid: getEdits().crop.grid,
        rotation: 0,
        straighten: 0,
        flipX: false,
        flipY: false,
      },
      'Reset crop',
    );
    syncUi();
  });

  row.append(rotBtn, flipHBtn, flipVBtn, gridBtn, resetBtn);

  const straightenWheel = createHorizontalWheel({
    label: 'Straighten',
    icon: ICONS.straighten,
    dotColor: '#D4D6DC',
    min: -20,
    max: 20,
    step: 0.1,
    defaultValue: 0,
    value: getEdits().crop.straighten ?? 0,
    displayScale: 1,
    tickStep: 2,
    minorTicks: 1,
    majorPx: 36,
    signed: true,
    format: (v) => `${v > 0.04 ? '+' : ''}${Math.abs(v) < 0.05 ? '0.0' : v.toFixed(1)}°`,
    formatTick: (dv) => `${dv > 0 ? '+' : ''}${dv}`,
    onInput: (val) => {
      const cur = getEdits().crop;
      onCropChange({ ...cur, straighten: val });
      syncResetOnly();
    },
    onCommit: (val) => {
      const cur = getEdits().crop;
      const lbl = Math.abs(val) < 0.05 ? 'Straighten 0.0°' : `Straighten ${val > 0 ? '+' : ''}${val.toFixed(1)}°`;
      onCropChange({ ...cur, straighten: val }, lbl);
      syncResetOnly();
    },
  });

  const syncResetOnly = () => {
    resetBtn.hidden = !isCropModified(getEdits());
  };

  const syncUi = () => {
    const c = getEdits().crop;
    for (const [id, b] of aspectBtns) {
      b.classList.toggle('is-active', c.aspectRatio === id);
    }
    const rotLbl = rotBtn.querySelector('.oms-crop-chip-lbl')!;
    rotLbl.textContent = c.rotation !== 0 ? `${c.rotation}°` : 'Rotate';
    rotBtn.classList.toggle('is-active', c.rotation !== 0);
    flipHBtn.classList.toggle('is-active', c.flipX);
    flipVBtn.classList.toggle('is-active', c.flipY);
    gridBtn.querySelector('.oms-crop-chip-lbl')!.textContent = GRID_LABELS[c.grid];
    straightenWheel.setValue(c.straighten ?? 0);
    syncResetOnly();
  };

  syncUi();
  el.append(row, straightenWheel.el);
  return { el, syncValues: syncUi };
}
