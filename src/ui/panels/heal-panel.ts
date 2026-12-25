import type { EditState, HealSpot } from '../../engine/types.ts';
import { ICONS } from '../icons.ts';
import { createParamStrip } from '../param-strip.ts';
import { createVernier } from '../vernier.ts';

export interface HealPanelState {
  brushSize: number;
  feather: number;
}

export function createHealPanel(
  getEdits: () => EditState,
  state: HealPanelState,
  onStateChange: (next: HealPanelState) => void,
  onSpotsChange: (spots: HealSpot[]) => void,
  onCancel: () => void,
  onDone: () => void,
): { el: HTMLElement; refreshCount: () => void } {
  const el = document.createElement('div');
  el.className = 'oms-subsheet oms-heal-panel';

  const topRow = document.createElement('div');
  topRow.className = 'oms-heal-top oms-fade-on-scrub';

  const countEl = document.createElement('span');
  countEl.className = 'oms-heal-count tabular-nums';

  const acts = document.createElement('div');
  acts.className = 'oms-mask-act-group';
  const undoBtn = document.createElement('button');
  undoBtn.type = 'button';
  undoBtn.className = 'oms-preset-chip';
  undoBtn.textContent = 'Undo Pin';
  undoBtn.addEventListener('click', () => {
    const s = getEdits().healSpots;
    if (s.length) {
      onSpotsChange(s.slice(0, -1));
      refreshCount();
    }
  });
  const clearBtn = document.createElement('button');
  clearBtn.type = 'button';
  clearBtn.className = 'oms-preset-chip oms-danger';
  clearBtn.textContent = 'Clear All';
  clearBtn.addEventListener('click', () => {
    onSpotsChange([]);
    refreshCount();
  });
  acts.append(undoBtn, clearBtn);
  topRow.append(countEl, acts);

  let activeKey: 'size' | 'feather' = 'size';
  const cfg = (k: 'size' | 'feather') =>
    k === 'size'
      ? { min: 10, max: 100, def: 32, value: state.brushSize, fmt: (v: number) => String(Math.round(v)) }
      : { min: 0, max: 100, def: 55, value: state.feather, fmt: (v: number) => String(Math.round(v)) };

  const strip = createParamStrip(
    [
      { key: 'size', label: 'Size', isModified: () => state.brushSize !== 32, displayValue: () => String(Math.round(state.brushSize)) },
      { key: 'feather', label: 'Feather', isModified: () => state.feather !== 55, displayValue: () => String(Math.round(state.feather)) },
    ],
    activeKey,
    (k) => {
      activeKey = k as 'size' | 'feather';
      dial.updateConfig({ ...cfg(activeKey), step: 1 });
    },
  );

  const dial = createVernier({
    ...cfg(activeKey),
    step: 1,
    compact: true,
    onInput: (val) => {
      state = activeKey === 'size' ? { ...state, brushSize: val } : { ...state, feather: val };
      onStateChange(state);
      strip.sync(activeKey);
    },
  });

  const refreshCount = () => {
    const n = getEdits().healSpots.length;
    countEl.textContent = n === 0 ? 'Tap blemish on photo' : `${n} pin${n === 1 ? '' : 's'}`;
    undoBtn.disabled = n === 0;
    clearBtn.disabled = n === 0;
  };

  const footer = document.createElement('div');
  footer.className = 'oms-sub-footer oms-fade-on-scrub';
  footer.innerHTML = `
    <button type="button" class="oms-foot-cancel" data-cancel>${ICONS.x} Cancel</button>
    <span class="oms-foot-title">SPOT HEAL</span>
    <button type="button" class="oms-foot-done" data-done>${ICONS.check} Done</button>`;
  footer.querySelector('[data-cancel]')?.addEventListener('click', onCancel);
  footer.querySelector('[data-done]')?.addEventListener('click', onDone);

  el.append(topRow, strip.el, dial.el, footer);
  refreshCount();
  return { el, refreshCount };
}
