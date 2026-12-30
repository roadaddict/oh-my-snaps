import type { EditState, HealSpot } from '../../engine/types.ts';
import { ICONS } from '../icons.ts';
import { createHorizontalWheel } from '../tactile-dial.ts';

export interface HealPanelState {
  brushSize: number;
  feather: number;
}

/** Modeless Spot Heal panel embedded inside Fix → [⊞] → Heal. */
export function createHealPanel(
  getEdits: () => EditState,
  state: HealPanelState,
  onStateChange: (next: HealPanelState) => void,
  onSpotsChange: (spots: HealSpot[], commitLabel?: string) => void,
): { el: HTMLElement; refreshCount: () => void } {
  const el = document.createElement('div');
  el.className = 'oms-heal-panel';

  const topRow = document.createElement('div');
  topRow.className = 'oms-heal-top oms-fade-on-scrub';

  const countEl = document.createElement('span');
  countEl.className = 'oms-heal-count tabular-nums';

  const acts = document.createElement('div');
  acts.className = 'oms-mask-act-group';
  const undoBtn = document.createElement('button');
  undoBtn.type = 'button';
  undoBtn.className = 'oms-preset-chip';
  undoBtn.textContent = 'Remove Last';
  undoBtn.addEventListener('click', () => {
    const s = getEdits().healSpots;
    if (s.length) {
      onSpotsChange(s.slice(0, -1), 'Removed heal pin');
      refreshCount();
    }
  });
  const clearBtn = document.createElement('button');
  clearBtn.type = 'button';
  clearBtn.className = 'oms-preset-chip oms-danger';
  clearBtn.textContent = 'Clear All';
  clearBtn.addEventListener('click', () => {
    onSpotsChange([], 'Cleared heal pins');
    refreshCount();
  });
  acts.append(undoBtn, clearBtn);
  topRow.append(countEl, acts);

  const wheels = document.createElement('div');
  wheels.className = 'oms-hwheel-stack';

  const sizeWheel = createHorizontalWheel({
    label: 'Size',
    icon: ICONS.heal,
    min: 10,
    max: 100,
    step: 1,
    defaultValue: 32,
    value: state.brushSize,
    displayScale: 1,
    tickStep: 20,
    minorTicks: 1,
    majorPx: 28,
    signed: false,
    format: (v) => String(Math.round(v)),
    onInput: (val) => {
      state = { ...state, brushSize: val };
      onStateChange(state);
    },
  });

  const featherWheel = createHorizontalWheel({
    label: 'Feather',
    icon: ICONS.fade,
    min: 0,
    max: 100,
    step: 1,
    defaultValue: 55,
    value: state.feather,
    displayScale: 1,
    tickStep: 20,
    minorTicks: 1,
    majorPx: 28,
    signed: false,
    format: (v) => String(Math.round(v)),
    onInput: (val) => {
      state = { ...state, feather: val };
      onStateChange(state);
    },
  });

  wheels.append(sizeWheel.el, featherWheel.el);

  const refreshCount = () => {
    const n = getEdits().healSpots.length;
    countEl.textContent = n === 0 ? 'Tap blemish on photo' : `${n} pin${n === 1 ? '' : 's'}`;
    undoBtn.disabled = n === 0;
    clearBtn.disabled = n === 0;
  };

  el.append(topRow, wheels);
  refreshCount();
  return { el, refreshCount };
}
