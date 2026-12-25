import type { EditState, MaskLayer } from '../../engine/types.ts';
import { ICONS } from '../icons.ts';
import { createParamStrip } from '../param-strip.ts';
import { createVernier, formatSigned } from '../vernier.ts';

type MaskParamKey = 'exposure' | 'contrast' | 'temperature' | 'saturation' | 'feather' | 'brushSize';

export interface MasksPanelState {
  selectedMaskId: string | null;
  showOverlay: boolean;
}

export function createMasksPanel(
  getEdits: () => EditState,
  state: MasksPanelState,
  onStateChange: (next: MasksPanelState) => void,
  onMasksChange: (masks: MaskLayer[]) => void,
  onCancel: () => void,
  onDone: () => void,
): HTMLElement {
  const el = document.createElement('div');
  el.className = 'oms-subsheet oms-masks-panel';

  let activeKey: MaskParamKey = 'exposure';

  const topRow = document.createElement('div');
  topRow.className = 'oms-masks-top oms-fade-on-scrub';

  const pillsRow = document.createElement('div');
  pillsRow.className = 'oms-masks-pills no-scrollbar oms-fade-on-scrub';

  const controlsHost = document.createElement('div');
  controlsHost.className = 'oms-masks-controls';

  const addMask = (type: 'radial' | 'linear' | 'brush') => {
    const masks = getEdits().masks;
    if (masks.length >= 8) return;
    const count = masks.filter((m) => m.type === type).length + 1;
    const m: MaskLayer = {
      id: `mask-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      name: `${type[0].toUpperCase()}${type.slice(1)} ${count}`,
      type,
      enabled: true,
      inverted: false,
      x: 0.5,
      y: 0.5,
      radiusX: type === 'radial' ? 0.32 : 0.25,
      radiusY: type === 'radial' ? 0.32 : 0.25,
      angle: 90,
      feather: 50,
      brushSize: 38,
      strokes: type === 'brush' ? [] : undefined,
      exposure: 0,
      contrast: 0,
      temperature: 0,
      saturation: 0,
    };
    const next = [...masks, m];
    state = { selectedMaskId: m.id, showOverlay: true };
    onStateChange(state);
    onMasksChange(next);
    render();
  };

  const render = () => {
    const masks = getEdits().masks;
    if (!state.selectedMaskId && masks.length > 0) {
      state = { ...state, selectedMaskId: masks[0].id };
      onStateChange(state);
    }
    const sel = masks.find((m) => m.id === state.selectedMaskId) ?? null;

    topRow.innerHTML = `
      <div class="oms-mask-add-group">
        <button type="button" class="oms-preset-chip" data-add="radial">+ Radial</button>
        <button type="button" class="oms-preset-chip" data-add="linear">+ Linear</button>
        <button type="button" class="oms-preset-chip" data-add="brush">+ Brush</button>
      </div>
      <div class="oms-mask-act-group">
        ${sel ? `<button type="button" class="oms-icon-circle-sm${sel.inverted ? ' is-on' : ''}" data-ma="invert" title="Invert mask" aria-label="Invert mask">${ICONS.flipH}</button>` : ''}
        <button type="button" class="oms-icon-circle-sm${state.showOverlay ? ' is-on' : ''}" data-ma="overlay" title="Toggle overlay" aria-label="Toggle mask overlay">${state.showOverlay ? ICONS.eye : ICONS.eyeOff}</button>
        ${sel ? `<button type="button" class="oms-icon-circle-sm oms-danger" data-ma="del" title="Delete mask" aria-label="Delete mask">${ICONS.trash}</button>` : ''}
      </div>`;

    topRow.querySelectorAll<HTMLButtonElement>('[data-add]').forEach((b) => {
      b.addEventListener('click', () => addMask(b.dataset.add as 'radial' | 'linear' | 'brush'));
    });
    topRow.querySelector('[data-ma="invert"]')?.addEventListener('click', () => {
      if (!sel) return;
      onMasksChange(masks.map((m) => (m.id === sel.id ? { ...m, inverted: !m.inverted } : m)));
      render();
    });
    topRow.querySelector('[data-ma="overlay"]')?.addEventListener('click', () => {
      state = { ...state, showOverlay: !state.showOverlay };
      onStateChange(state);
      render();
    });
    topRow.querySelector('[data-ma="del"]')?.addEventListener('click', () => {
      if (!sel) return;
      const next = masks.filter((m) => m.id !== sel.id);
      state = { ...state, selectedMaskId: next[0]?.id ?? null };
      onStateChange(state);
      onMasksChange(next);
      render();
    });

    pillsRow.innerHTML = '';
    for (const m of masks) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `oms-cat-tab${sel?.id === m.id ? ' is-active' : ''}`;
      b.innerHTML = `<span>${m.name}</span><span class="oms-tab-dot"></span>`;
      b.addEventListener('click', () => {
        state = { ...state, selectedMaskId: m.id };
        onStateChange(state);
        render();
      });
      pillsRow.appendChild(b);
    }

    controlsHost.innerHTML = '';
    if (!sel) {
      const hint = document.createElement('p');
      hint.className = 'oms-empty-note';
      hint.textContent = 'Add a Radial, Linear, or Brush mask to adjust part of the photo.';
      controlsHost.appendChild(hint);
      return;
    }

    const keys: { key: MaskParamKey; label: string; min: number; max: number; step: number; def: number; fmt: (v: number) => string }[] = [
      { key: 'exposure', label: 'Exposure', min: -2, max: 2, step: 0.05, def: 0, fmt: (v) => formatSigned(v, 2) },
      { key: 'contrast', label: 'Contrast', min: -100, max: 100, step: 1, def: 0, fmt: (v) => formatSigned(v) },
      { key: 'temperature', label: 'Temp', min: -100, max: 100, step: 1, def: 0, fmt: (v) => formatSigned(v) },
      { key: 'saturation', label: 'Sat', min: -100, max: 100, step: 1, def: 0, fmt: (v) => formatSigned(v) },
      { key: 'feather', label: 'Feather', min: 0, max: 100, step: 1, def: 50, fmt: (v) => String(Math.round(v)) },
    ];
    if (sel.type === 'brush') {
      keys.push({ key: 'brushSize', label: 'Size', min: 8, max: 100, step: 1, def: 38, fmt: (v) => String(Math.round(v)) });
    }
    if (!keys.some((k) => k.key === activeKey)) activeKey = 'exposure';

    const curMask = () => getEdits().masks.find((m) => m.id === sel.id) ?? sel;
    const specFor = (k: MaskParamKey) => keys.find((x) => x.key === k) ?? keys[0];

    const strip = createParamStrip(
      keys.map((k) => ({
        key: k.key,
        label: k.label,
        isModified: () => Math.abs(curMask()[k.key] - k.def) > k.step * 0.4,
        displayValue: () => k.fmt(curMask()[k.key]),
      })),
      activeKey,
      (nextKey) => {
        activeKey = nextKey as MaskParamKey;
        const s = specFor(activeKey);
        dial.updateConfig({
          min: s.min,
          max: s.max,
          step: s.step,
          defaultValue: s.def,
          value: curMask()[activeKey],
          format: s.fmt,
        });
      },
    );

    const s0 = specFor(activeKey);
    const dial = createVernier({
      min: s0.min,
      max: s0.max,
      step: s0.step,
      defaultValue: s0.def,
      value: curMask()[activeKey],
      format: s0.fmt,
      compact: true,
      onInput: (val) => {
        onMasksChange(getEdits().masks.map((m) => (m.id === sel.id ? { ...m, [activeKey]: val } : m)));
        strip.sync(activeKey);
      },
    });

    controlsHost.append(strip.el, dial.el);
  };

  const footer = document.createElement('div');
  footer.className = 'oms-sub-footer oms-fade-on-scrub';
  footer.innerHTML = `
    <button type="button" class="oms-foot-cancel" data-cancel>${ICONS.x} Cancel</button>
    <span class="oms-foot-title">MASKS</span>
    <button type="button" class="oms-foot-done" data-done>${ICONS.check} Done</button>`;
  footer.querySelector('[data-cancel]')?.addEventListener('click', onCancel);
  footer.querySelector('[data-done]')?.addEventListener('click', onDone);

  el.append(topRow, pillsRow, controlsHost, footer);
  render();
  return el;
}
