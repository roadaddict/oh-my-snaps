import { isAnyCurveModified, isHslModified, isWheelsModified } from '../../engine/edit-math.ts';
import type { AdjustGroupId, EditState } from '../../engine/types.ts';
import { ICONS } from '../icons.ts';
import { createParamStrip } from '../param-strip.ts';
import { createVernier, formatSigned } from '../vernier.ts';

const GROUPS: readonly { id: AdjustGroupId; label: string; icon: string }[] = [
  { id: 'light', label: 'Light', icon: ICONS.sun },
  { id: 'curves', label: 'Curves', icon: ICONS.curve },
  { id: 'color', label: 'Color', icon: ICONS.palette },
  { id: 'hsl', label: 'HSL', icon: ICONS.sliders },
  { id: 'wheels', label: 'Wheels', icon: ICONS.disc },
  { id: 'detail', label: 'Detail', icon: ICONS.aperture },
  { id: 'masks', label: 'Masks', icon: ICONS.mask },
  { id: 'retouch', label: 'Spot Heal', icon: ICONS.heal },
];

export function isAdjustGroupModified(id: AdjustGroupId, e: EditState): boolean {
  switch (id) {
    case 'light': return !!(e.exposure || e.contrast || e.highlights || e.shadows || e.whites || e.blacks);
    case 'curves': return isAnyCurveModified(e.curves);
    case 'color': return !!(e.temperature || e.tint || e.vibrance || e.saturation || e.skinTone);
    case 'hsl': return isHslModified(e);
    case 'wheels': return isWheelsModified(e.wheels);
    case 'detail': return !!(e.clarity || e.texture || e.dehaze || e.sharpen || e.denoise);
    case 'masks': return e.masks.length > 0;
    case 'retouch': return e.healSpots.length > 0;
  }
}

export function createAdjustRootPanel(
  getEdits: () => EditState,
  onOpenGroup: (id: AdjustGroupId) => void,
): HTMLElement {
  const el = document.createElement('div');
  el.className = 'oms-adjust-grid no-scrollbar oms-fade-on-scrub';
  const edits = getEdits();

  for (const g of GROUPS) {
    const mod = isAdjustGroupModified(g.id, edits);
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `oms-adj-card${mod ? ' is-mod' : ''}`;
    b.dataset.adjGroup = g.id;
    b.innerHTML = `<span class="oms-adj-ic-wrap"><span class="oms-adj-ic">${g.icon}</span>${mod ? '<span class="oms-adj-dot-m"></span>' : ''}</span><span class="oms-adj-lbl">${g.label}</span>${mod ? '<span class="oms-adj-dot-d"></span>' : ''}`;
    b.addEventListener('click', () => onOpenGroup(g.id));
    el.appendChild(b);
  }
  return el;
}

export interface SimpleParamDef {
  key: keyof EditState;
  label: string;
  min: number;
  max: number;
  step: number;
  def: number;
  spectrum?: 'temp' | 'tint';
  fmt: (v: number) => string;
}

export const LIGHT_PARAMS: readonly SimpleParamDef[] = [
  { key: 'exposure', label: 'Exposure', min: -2, max: 2, step: 0.05, def: 0, fmt: (v) => formatSigned(v, 2) },
  { key: 'contrast', label: 'Contrast', min: -100, max: 100, step: 1, def: 0, fmt: (v) => formatSigned(v) },
  { key: 'highlights', label: 'Highlights', min: -100, max: 100, step: 1, def: 0, fmt: (v) => formatSigned(v) },
  { key: 'shadows', label: 'Shadows', min: -100, max: 100, step: 1, def: 0, fmt: (v) => formatSigned(v) },
  { key: 'whites', label: 'Whites', min: -100, max: 100, step: 1, def: 0, fmt: (v) => formatSigned(v) },
  { key: 'blacks', label: 'Blacks', min: -100, max: 100, step: 1, def: 0, fmt: (v) => formatSigned(v) },
];

export const COLOR_PARAMS: readonly SimpleParamDef[] = [
  { key: 'temperature', label: 'Temp', min: -100, max: 100, step: 1, def: 0, spectrum: 'temp', fmt: (v) => formatSigned(v) },
  { key: 'tint', label: 'Tint', min: -100, max: 100, step: 1, def: 0, spectrum: 'tint', fmt: (v) => formatSigned(v) },
  { key: 'vibrance', label: 'Vibrance', min: -100, max: 100, step: 1, def: 0, fmt: (v) => formatSigned(v) },
  { key: 'saturation', label: 'Saturation', min: -100, max: 100, step: 1, def: 0, fmt: (v) => formatSigned(v) },
  { key: 'skinTone', label: 'Skin', min: -50, max: 50, step: 1, def: 0, fmt: (v) => formatSigned(v) },
];

export const DETAIL_PARAMS: readonly SimpleParamDef[] = [
  { key: 'clarity', label: 'Clarity', min: -100, max: 100, step: 1, def: 0, fmt: (v) => formatSigned(v) },
  { key: 'dehaze', label: 'Dehaze', min: -100, max: 100, step: 1, def: 0, fmt: (v) => formatSigned(v) },
  { key: 'sharpen', label: 'Sharpen', min: 0, max: 100, step: 1, def: 0, fmt: (v) => String(Math.round(v)) },
  { key: 'denoise', label: 'Denoise', min: 0, max: 100, step: 1, def: 0, fmt: (v) => String(Math.round(v)) },
];

export function createSimpleParamSheet(
  title: string,
  params: readonly SimpleParamDef[],
  getEdits: () => EditState,
  onPatch: (patch: Partial<EditState>) => void,
  onCancel: () => void,
  onDone: () => void,
): HTMLElement {
  const el = document.createElement('div');
  el.className = 'oms-subsheet';

  let activeKey = params[0].key;
  const specFor = (k: keyof EditState) => params.find((p) => p.key === k) ?? params[0];
  const valFor = (k: keyof EditState) => Number(getEdits()[k] ?? 0);
  const anyModified = () => params.some((p) => Math.abs(valFor(p.key) - p.def) > p.step * 0.4);

  const strip = createParamStrip(
    params.map((p) => ({
      key: String(p.key),
      label: p.label,
      isModified: () => Math.abs(valFor(p.key) - p.def) > p.step * 0.4,
      displayValue: () => p.fmt(valFor(p.key)),
    })),
    String(activeKey),
    (nextKey) => {
      activeKey = nextKey as keyof EditState;
      const spec = specFor(activeKey);
      dial.updateConfig({
        min: spec.min,
        max: spec.max,
        step: spec.step,
        defaultValue: spec.def,
        spectrum: spec.spectrum,
        value: valFor(activeKey),
        format: spec.fmt,
      });
    },
  );
  if (params.length === 4) strip.el.classList.add('is-grid-4');

  const footer = document.createElement('div');
  footer.className = 'oms-sub-footer oms-fade-on-scrub';
  footer.innerHTML = `
    <button type="button" class="oms-foot-cancel" data-cancel>${ICONS.x} Cancel</button>
    <span class="oms-foot-center">
      <span class="oms-foot-title">${title.toUpperCase()}</span>
      <button type="button" class="oms-foot-reset" data-reset aria-label="Reset ${title}" hidden>${ICONS.reset}</button>
    </span>
    <button type="button" class="oms-foot-done" data-done>${ICONS.check} Done</button>`;

  const resetBtn = footer.querySelector<HTMLButtonElement>('[data-reset]')!;
  const syncReset = () => {
    resetBtn.hidden = !anyModified();
  };

  const init = specFor(activeKey);
  const dial = createVernier({
    min: init.min,
    max: init.max,
    step: init.step,
    defaultValue: init.def,
    spectrum: init.spectrum,
    value: valFor(activeKey),
    format: init.fmt,
    onInput: (val) => {
      onPatch({ [activeKey]: val } as Partial<EditState>);
      strip.sync(String(activeKey));
      syncReset();
    },
    onCommit: () => syncReset(),
  });

  footer.querySelector('[data-cancel]')?.addEventListener('click', onCancel);
  footer.querySelector('[data-done]')?.addEventListener('click', onDone);
  resetBtn.addEventListener('click', () => {
    const patch: Record<string, number> = {};
    for (const p of params) patch[String(p.key)] = p.def;
    if (params.some((p) => p.key === 'clarity')) patch.texture = 0;
    onPatch(patch as Partial<EditState>);
    strip.sync(String(activeKey));
    dial.setValue(valFor(activeKey));
    syncReset();
  });

  syncReset();
  el.append(strip.el, dial.el, footer);
  return el;
}
