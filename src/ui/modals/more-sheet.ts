import { countActiveEdits } from '../../engine/edit-math.ts';
import type { PhotoRecord } from '../../engine/types.ts';
import { ICONS } from '../icons.ts';
import { getActiveTheme, UI_THEMES } from '../themes.ts';

export interface MoreSheetCallbacks {
  photo: PhotoRecord;
  dims: { width: number; height: number };
  hasCopiedEdits: boolean;
  historyCount: number;
  showHistogram: boolean;
  onToggleHistogram: () => void;
  onToggleFavourite: () => void;
  onOpenStyles: () => void;
  onOpenProTool: (tool: 'curves' | 'heal' | 'tone' | 'wheels' | 'lab') => void;
  onImportPreset: () => void;
  onOpenColorCopy: () => void;
  onOpenHistory: () => void;
  onCopyEdits: () => void;
  onPasteEdits: () => void;
  onResetAll: () => void;
  onExportBackup: () => void;
  onRestoreBackup: () => void;
}

export function openMoreSheet(cb: MoreSheetCallbacks): void {
  document.querySelector('.oms-more-ov')?.remove();
  const themeName = UI_THEMES.find((t) => t.id === getActiveTheme())?.name ?? getActiveTheme();
  const activeCount = countActiveEdits(cb.photo.edits);
  const exif = cb.photo.exif;
  const cameraLine = [exif?.camera, exif?.lens].filter(Boolean).join(' · ');
  const exposureLine = [exif?.focalLength, exif?.aperture, exif?.shutter, exif?.iso].filter(Boolean).join(' · ');
  const exifLine = [cameraLine, exposureLine].filter(Boolean).join(' · ');
  const editWord = activeCount === 1 ? 'edit' : 'edits';

  const ov = document.createElement('div');
  ov.className = 'oms-modal-ov oms-more-ov';
  ov.setAttribute('role', 'dialog');
  ov.setAttribute('aria-modal', 'true');
  ov.setAttribute('aria-label', 'Options');

  ov.innerHTML = `<div class="oms-modal-card">
    <div class="oms-sheet-handle" aria-hidden="true"></div>
    <div class="oms-modal-head">
      <h2 class="font-display">Options</h2>
      <button type="button" class="oms-icon-circle" data-close aria-label="Close options">${ICONS.x}</button>
    </div>
    <div class="oms-more-section-lbl">Pro tools</div>
    <div class="oms-pro-grid">
      <button type="button" class="oms-pro-tile" data-act="pro-curves">
        <span class="oms-pro-tile-ic">${ICONS.curve}</span>
        <span class="oms-pro-tile-lbl">Tone Curves</span>
      </button>
      <button type="button" class="oms-pro-tile" data-act="pro-heal">
        <span class="oms-pro-tile-ic">${ICONS.heal}</span>
        <span class="oms-pro-tile-lbl">Spot Heal</span>
      </button>
      <button type="button" class="oms-pro-tile" data-act="pro-tone">
        <span class="oms-pro-tile-ic">${ICONS.sliders}</span>
        <span class="oms-pro-tile-lbl">Tone &amp; Detail</span>
      </button>
      <button type="button" class="oms-pro-tile" data-act="pro-wheels">
        <span class="oms-pro-tile-ic">${ICONS.disc}</span>
        <span class="oms-pro-tile-lbl">Color Wheels</span>
      </button>
      <button type="button" class="oms-pro-tile" data-act="pro-lab">
        <span class="oms-pro-tile-ic">${ICONS.filmFrame}</span>
        <span class="oms-pro-tile-lbl">Film Chemistry</span>
      </button>
      <button type="button" class="oms-pro-tile${cb.photo.edits.colorCopy.active ? ' is-active' : ''}" data-act="colorcopy">
        <span class="oms-pro-tile-ic">${ICONS.pipette}</span>
        <span class="oms-pro-tile-lbl">Color Match</span>
      </button>
    </div>
    <div class="oms-more-quick-row">
      <button type="button" class="oms-more-quick-btn" data-act="copy">${ICONS.copy}<span>Copy</span></button>
      <button type="button" class="oms-more-quick-btn" data-act="paste"${cb.hasCopiedEdits ? '' : ' disabled'}>${ICONS.paste}<span>Paste</span></button>
      <button type="button" class="oms-more-quick-btn oms-danger" data-act="reset">${ICONS.reset}<span>Reset</span></button>
    </div>
    <div class="oms-more-clean-list">
      <button type="button" class="oms-more-clean-row" data-act="histogram">
        <span class="oms-more-row-l"><span class="${cb.showHistogram ? 'oms-accent-ic' : ''}">${ICONS.histogram}</span><span>Histogram</span></span>
        <span class="oms-more-pill-val${cb.showHistogram ? ' is-on' : ''}">${cb.showHistogram ? 'On' : 'Off'}</span>
      </button>
      <button type="button" class="oms-more-clean-row" data-act="history">
        <span class="oms-more-row-l">${ICONS.history}<span>Edit history</span></span>
        <span class="oms-more-meta tabular-nums">${cb.historyCount}</span>
      </button>
      <button type="button" class="oms-more-clean-row" data-act="styles">
        <span class="oms-more-row-l"><span class="oms-accent-ic">${ICONS.palette}</span><span>Appearance</span></span>
        <span class="oms-more-badge">${themeName}</span>
      </button>
    </div>
    <div class="oms-more-meta-foot">
      <span class="tabular-nums">${cb.photo.name} · ${cb.dims.width} × ${cb.dims.height} · ${activeCount} ${editWord}</span>
      ${exifLine ? `<span class="tabular-nums">${exifLine}</span>` : ''}
    </div>
  </div>`;

  ov.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t === ov || t.closest('[data-close]')) {
      ov.remove();
      return;
    }
    const act = t.closest<HTMLButtonElement>('[data-act]')?.dataset.act;
    if (!act) return;
    ov.remove();
    switch (act) {
      case 'pro-curves': cb.onOpenProTool('curves'); break;
      case 'pro-heal': cb.onOpenProTool('heal'); break;
      case 'pro-tone': cb.onOpenProTool('tone'); break;
      case 'pro-wheels': cb.onOpenProTool('wheels'); break;
      case 'pro-lab': cb.onOpenProTool('lab'); break;
      case 'fav': cb.onToggleFavourite(); break;
      case 'histogram': cb.onToggleHistogram(); break;
      case 'styles': cb.onOpenStyles(); break;
      case 'import': cb.onImportPreset(); break;
      case 'colorcopy': cb.onOpenColorCopy(); break;
      case 'history': cb.onOpenHistory(); break;
      case 'copy': cb.onCopyEdits(); break;
      case 'paste': cb.onPasteEdits(); break;
      case 'reset': cb.onResetAll(); break;
      case 'backup': cb.onExportBackup(); break;
      case 'restore': cb.onRestoreBackup(); break;
    }
  });
  document.body.appendChild(ov);
}
