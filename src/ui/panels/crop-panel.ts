import { constrainCropRect, getAspectRatioValue, getOrientedDimensions, isCropModified } from '../../engine/edit-math.ts';
import type { AspectRatioId, CropState, EditState, GridType } from '../../engine/types.ts';
import { ICONS } from '../icons.ts';

/**
 * Clean Crop sub-sheet matching CropPanel.tsx — intentionally excludes Straighten & Skew sliders.
 */
export function createCropPanel(
  imgW: number,
  imgH: number,
  getEdits: () => EditState,
  onCropChange: (next: CropState) => void,
  onCancel: () => void,
  onApply: () => void,
): HTMLElement {
  const el = document.createElement('div');
  el.className = 'oms-subsheet oms-crop-panel';

  const actions = document.createElement('div');
  actions.className = 'oms-crop-actions oms-fade-on-scrub';
  actions.innerHTML = `
    <button type="button" class="oms-crop-act" data-ca="rotate">${ICONS.rotate}<span>Rotate</span></button>
    <button type="button" class="oms-crop-act" data-ca="flipX">${ICONS.flipH}<span>Flip H</span></button>
    <button type="button" class="oms-crop-act" data-ca="flipY">${ICONS.flipV}<span>Flip V</span></button>`;

  const selectsRow = document.createElement('div');
  selectsRow.className = 'oms-crop-selects oms-fade-on-scrub';

  const c0 = getEdits().crop;
  selectsRow.innerHTML = `
    <div class="oms-crop-col">
      <label class="oms-crop-lbl" for="oms-crop-ar">Aspect Ratio</label>
      <div class="oms-crop-ar-row">
        <div class="oms-sel-wrap">
          <select id="oms-crop-ar" class="oms-tonal-select" data-crop-ar>
            <option value="as-shot"${c0.aspectRatio === 'as-shot' ? ' selected' : ''}>As Shot</option>
            <option value="free"${c0.aspectRatio === 'free' ? ' selected' : ''}>Free</option>
            <option value="1:1"${c0.aspectRatio === '1:1' ? ' selected' : ''}>1:1</option>
            <option value="4:5"${c0.aspectRatio === '4:5' ? ' selected' : ''}>4:5</option>
            <option value="3:2"${c0.aspectRatio === '3:2' ? ' selected' : ''}>3:2</option>
            <option value="4:3"${c0.aspectRatio === '4:3' ? ' selected' : ''}>4:3</option>
            <option value="16:9"${c0.aspectRatio === '16:9' ? ' selected' : ''}>16:9</option>
          </select>
          <span class="oms-sel-chev" aria-hidden="true">${ICONS.chevronDown}</span>
        </div>
        <button type="button" class="oms-icon-circle" data-ca="orient" aria-label="Swap orientation"></button>
      </div>
    </div>
    <div class="oms-crop-col">
      <label class="oms-crop-lbl" for="oms-crop-grid">Grid</label>
      <div class="oms-sel-wrap">
        <select id="oms-crop-grid" class="oms-tonal-select" data-crop-grid>
          <option value="thirds"${c0.grid === 'thirds' ? ' selected' : ''}>Rule of thirds</option>
          <option value="golden"${c0.grid === 'golden' ? ' selected' : ''}>Golden ratio</option>
          <option value="center"${c0.grid === 'center' ? ' selected' : ''}>Center cross</option>
          <option value="off"${c0.grid === 'off' ? ' selected' : ''}>Grid off</option>
        </select>
        <span class="oms-sel-chev" aria-hidden="true">${ICONS.chevronDown}</span>
      </div>
    </div>`;

  const footer = document.createElement('div');
  footer.className = 'oms-sub-footer oms-fade-on-scrub';
  footer.innerHTML = `
    <button type="button" class="oms-foot-cancel" data-cancel>${ICONS.x} Cancel</button>
    <span class="oms-foot-center">
      <span class="oms-foot-title">CROP</span>
      <button type="button" class="oms-foot-reset" data-reset aria-label="Reset crop" hidden>${ICONS.reset}</button>
    </span>
    <button type="button" class="oms-foot-done" data-done>${ICONS.check} Apply</button>`;

  const orientBtn = selectsRow.querySelector<HTMLButtonElement>('[data-ca="orient"]')!;
  const rotBtn = actions.querySelector<HTMLButtonElement>('[data-ca="rotate"]')!;
  const flipXBtn = actions.querySelector<HTMLButtonElement>('[data-ca="flipX"]')!;
  const flipYBtn = actions.querySelector<HTMLButtonElement>('[data-ca="flipY"]')!;
  const resetBtn = footer.querySelector<HTMLButtonElement>('[data-reset]')!;

  const syncUi = () => {
    const c = getEdits().crop;
    const rotSpan = rotBtn.querySelector('span')!;
    rotSpan.textContent = c.rotation !== 0 ? `${c.rotation}°` : 'Rotate';
    rotBtn.classList.toggle('is-on', c.rotation !== 0);
    flipXBtn.classList.toggle('is-on', c.flipX);
    flipYBtn.classList.toggle('is-on', c.flipY);
    const canSwap = c.aspectRatio !== 'free' && c.aspectRatio !== '1:1';
    orientBtn.disabled = !canSwap;
    orientBtn.innerHTML = c.orientation === 'landscape' ? ICONS.rectH : ICONS.rectV;
    orientBtn.title = c.orientation === 'landscape' ? 'Landscape' : 'Portrait';
    resetBtn.hidden = !isCropModified(getEdits());
  };

  const updateWithRatio = (patch: Partial<CropState>) => {
    const cur = getEdits().crop;
    const next: CropState = { ...cur, ...patch, rect: { ...(patch.rect ?? cur.rect) } };
    const { width: ow, height: oh } = getOrientedDimensions(imgW, imgH, next.rotation);
    const ar = getAspectRatioValue(next.aspectRatio, next.orientation, ow, oh);
    if (ar && (patch.aspectRatio || patch.orientation || patch.rotation !== undefined)) {
      next.rect = constrainCropRect({ x: 0, y: 0, width: 1, height: 1 }, ar, ow, oh);
    }
    onCropChange(next);
    syncUi();
  };

  rotBtn.addEventListener('click', () => {
    const cur = getEdits().crop;
    const nextRot = ((cur.rotation + 90) % 360) as 0 | 90 | 180 | 270;
    updateWithRatio({ rotation: nextRot, rect: { x: 0, y: 0, width: 1, height: 1 } });
  });
  flipXBtn.addEventListener('click', () => {
    const cur = getEdits().crop;
    onCropChange({ ...cur, flipX: !cur.flipX });
    syncUi();
  });
  flipYBtn.addEventListener('click', () => {
    const cur = getEdits().crop;
    onCropChange({ ...cur, flipY: !cur.flipY });
    syncUi();
  });
  orientBtn.addEventListener('click', () => {
    const cur = getEdits().crop;
    updateWithRatio({ orientation: cur.orientation === 'landscape' ? 'portrait' : 'landscape' });
  });
  selectsRow.querySelector<HTMLSelectElement>('[data-crop-ar]')?.addEventListener('change', (e) => {
    updateWithRatio({ aspectRatio: (e.target as HTMLSelectElement).value as AspectRatioId });
  });
  selectsRow.querySelector<HTMLSelectElement>('[data-crop-grid]')?.addEventListener('change', (e) => {
    const cur = getEdits().crop;
    onCropChange({ ...cur, grid: (e.target as HTMLSelectElement).value as GridType });
    syncUi();
  });

  footer.querySelector('[data-cancel]')?.addEventListener('click', onCancel);
  footer.querySelector('[data-done]')?.addEventListener('click', onApply);
  resetBtn.addEventListener('click', () => {
    const orientation = imgW >= imgH ? 'landscape' : 'portrait';
    onCropChange({
      rect: { x: 0, y: 0, width: 1, height: 1 },
      aspectRatio: 'as-shot',
      orientation,
      grid: getEdits().crop.grid,
      rotation: 0,
      flipX: false,
      flipY: false,
    });
    const arSel = selectsRow.querySelector<HTMLSelectElement>('[data-crop-ar]');
    if (arSel) arSel.value = 'as-shot';
    syncUi();
  });

  syncUi();
  el.append(actions, selectsRow, footer);
  return el;
}
