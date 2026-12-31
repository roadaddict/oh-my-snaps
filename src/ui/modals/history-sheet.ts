import type { HistoryState } from '../../engine/edit-math.ts';
import { registerOverlayClose } from '../close-watcher.ts';
import { ICONS } from '../icons.ts';

export function openHistorySheet(
  history: HistoryState,
  onJump: (index: number) => void,
  onUndo: () => void,
  onRedo: () => void,
): void {
  document.querySelector('.oms-hist-ov')?.remove();
  const ov = document.createElement('div');
  ov.className = 'oms-modal-ov oms-hist-ov';
  ov.setAttribute('role', 'dialog');
  ov.setAttribute('aria-modal', 'true');
  ov.setAttribute('aria-label', 'Edit history');
  const cleanupClose = registerOverlayClose(() => ov.remove());
  const closeSheet = () => {
    cleanupClose();
    ov.remove();
  };

  const rows = [...history.entries]
    .map((entry, idx) => ({ entry, idx }))
    .reverse()
    .map(({ entry, idx }) => {
      const cur = idx === history.index;
      const time = new Date(entry.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      return `<button type="button" class="oms-more-row${cur ? ' is-current' : ''}" data-hi="${idx}">
        <span class="oms-more-row-l"><span class="oms-hist-dot"></span><span>${entry.label}</span></span>
        <span class="oms-more-meta tabular-nums">${time}</span>
      </button>`;
    })
    .join('');

  ov.innerHTML = `<div class="oms-modal-card">
    <div class="oms-modal-head">
      <h2 class="font-display">Edit History</h2>
      <div class="oms-head-actions">
        <button type="button" class="oms-icon-circle-sm" data-h="undo" aria-label="Undo"${history.index <= 0 ? ' disabled' : ''}>${ICONS.undo}</button>
        <button type="button" class="oms-icon-circle-sm" data-h="redo" aria-label="Redo"${history.index >= history.entries.length - 1 ? ' disabled' : ''}>${ICONS.redo}</button>
        <button type="button" class="oms-icon-circle" data-close aria-label="Close history">${ICONS.x}</button>
      </div>
    </div>
    <div class="oms-more-list oms-scroll-list">${rows}</div>
  </div>`;

  ov.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t === ov || t.closest('[data-close]')) {
      closeSheet();
      return;
    }
    const h = t.closest<HTMLButtonElement>('[data-h]')?.dataset.h;
    if (h === 'undo') {
      closeSheet();
      onUndo();
      return;
    }
    if (h === 'redo') {
      closeSheet();
      onRedo();
      return;
    }
    const hi = t.closest<HTMLButtonElement>('[data-hi]')?.dataset.hi;
    if (hi !== undefined) {
      closeSheet();
      onJump(Number(hi));
    }
  });
  document.body.appendChild(ov);
}
