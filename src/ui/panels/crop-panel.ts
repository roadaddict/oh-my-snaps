import { constrainCropRect, getAspectRatioValue, getOrientedDimensions } from '../../engine/edit-math.ts';
import type { AspectRatioId, CropState, EditState, GridType } from '../../engine/types.ts';
import { ICONS } from '../icons.ts';

/**
 * Clean Crop sub-sheet — intentionally excludes Straighten & Skew sliders
 * per strict product invariant.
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

  const c = getEdits().crop;
  selectsRow.innerHTML = `
    <label class="oms-crop-field">
      <span>Ratio</span>
      <select class="oms-tonal-select" data-crop-ar aria-label="Aspect ratio">
        <option value="as-shot"${c.aspectRatio === 'as-shot' ? ' selected' : ''}>As Shot</option>
        <option value="free"${c.aspectRatio === 'free' ? ' selected' : ''}>Free</option>
        <option value="1:1"${c.aspectRatio === '1:1' ? ' selected' : ''}>1:1</option>
        <option value="4:5"${c.aspectRatio === '4:5' ? ' selected' : ''}>4:5</option>
        <option value="3:2"${c.aspectRatio === '3:2' ? ' selected' : ''}>3:2</option>
        <option value="4:3"${c.aspectRatio === '4:3' ? ' selected' : ''}>4:3</option>
        <option value="16:9"${c.aspectRatio === '16:9' ? ' selected' : ''}>16:9</option>
      </select>
    </label>
    <button type="button" class="oms-icon-circle-sm" data-ca="orient" title="Swap orientation" aria-label="Swap orientation">${ICONS.orientation}</button>
    <label class="oms-crop-field">
      <span>Grid</span>
      <select class="oms-tonal-select" data-crop-grid aria-label="Crop grid">
        <option value="thirds"${c.grid === 'thirds' ? ' selected' : ''}>Rule of thirds</option>
        <option value="golden"${c.grid === 'golden' ? ' selected' : ''}>Golden ratio</option>
        <option value="center"${c.grid === 'center' ? ' selected' : ''}>Center cross</option>
        <option value="off"${c.grid === 'off' ? ' selected' : ''}>Grid off</option>
      </select>
    </label>`;

  const updateWithRatio = (patch: Partial<CropState>) => {
    const cur = getEdits().crop;
    const next: CropState = { ...cur, ...patch, rect: { ...(patch.rect ?? cur.rect) } };
    const { width: ow, height: oh } = getOrientedDimensions(imgW, imgH, next.rotation);
    const ar = getAspectRatioValue(next.aspectRatio, next.orientation, ow, oh);
    if (ar && (patch.aspectRatio || patch.orientation || patch.rotation !== undefined)) {
      next.rect = constrainCropRect({ x: 0, y: 0, width: 1, height: 1 }, ar, ow, oh);
    }
    onCropChange(next);
  };

  actions.querySelector('[data-ca="rotate"]')?.addEventListener('click', () => {
    const cur = getEdits().crop;
    const nextRot = (((cur.rotation + 90) % 360) as 0 | 90 | 180 | 270);
    updateWithRatio({ rotation: nextRot, rect: { x: 0, y: 0, width: 1, height: 1 } });
  });
  actions.querySelector('[data-ca="flipX"]')?.addEventListener('click', () => {
    const cur = getEdits().crop;
    onCropChange({ ...cur, flipX: !cur.flipX });
  });
  actions.querySelector('[data-ca="flipY"]')?.addEventListener('click', () => {
    const cur = getEdits().crop;
    onCropChange({ ...cur, flipY: !cur.flipY });
  });
  selectsRow.querySelector('[data-ca="orient"]')?.addEventListener('click', () => {
    const cur = getEdits().crop;
    updateWithRatio({ orientation: cur.orientation === 'landscape' ? 'portrait' : 'landscape' });
  });
  selectsRow.querySelector<HTMLSelectElement>('[data-crop-ar]')?.addEventListener('change', (e) => {
    updateWithRatio({ aspectRatio: (e.target as HTMLSelectElement).value as AspectRatioId });
  });
  selectsRow.querySelector<HTMLSelectElement>('[data-crop-grid]')?.addEventListener('change', (e) => {
    const cur = getEdits().crop;
    onCropChange({ ...cur, grid: (e.target as HTMLSelectElement).value as GridType });
  });

  const footer = document.createElement('div');
  footer.className = 'oms-sub-footer oms-fade-on-scrub';
  footer.innerHTML = `
    <button type="button" class="oms-foot-cancel" data-cancel>${ICONS.x} Cancel</button>
    <span class="oms-foot-center">
      <span class="oms-foot-title">CROP</span>
      <button type="button" class="oms-foot-reset" data-reset aria-label="Reset crop">${ICONS.reset}</button>
    </span>
    <button type="button" class="oms-foot-done" data-done>${ICONS.check} Apply</button>`;

  footer.querySelector('[data-cancel]')?.addEventListener('click', onCancel);
  footer.querySelector('[data-done]')?.addEventListener('click', onApply);
  footer.querySelector('[data-reset]')?.addEventListener('click', () => {
    const orientation = imgW >= imgH ? 'landscape' : 'portrait';
    onCropChange({
      rect: { x: 0, y: 0, width: 1, height: 1 },
      aspectRatio: 'as-shot',
      orientation,
      grid: 'thirds',
      rotation: 0,
      flipX: false,
      flipY: false,
    });
    const arSel = selectsRow.querySelector<HTMLSelectElement>('[data-crop-ar]');
    const gSel = selectsRow.querySelector<HTMLSelectElement>('[data-crop-grid]');
    if (arSel) arSel.value = 'as-shot';
    if (gSel) gSel.value = 'thirds';
  });

  el.append(actions, selectsRow, footer);
  return el;
}
