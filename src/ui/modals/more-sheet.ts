import { countActiveEdits } from '../../engine/edit-math.ts';
import type { PhotoRecord } from '../../engine/types.ts';
import { ICONS } from '../icons.ts';
import { getActiveTheme, getActiveToolbar, TOOLBAR_STYLES, UI_THEMES } from '../themes.ts';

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
  const tbName = TOOLBAR_STYLES.find((t) => t.id === getActiveToolbar())?.name ?? getActiveToolbar();
  const activeCount = countActiveEdits(cb.photo.edits);
  const exif = cb.photo.exif;
  const cameraLine = [exif?.camera, exif?.lens].filter(Boolean).join(' · ');
  const exposureLine = [exif?.focalLength, exif?.aperture, exif?.shutter, exif?.iso].filter(Boolean).join(' · ');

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
    <div class="oms-more-list">
      <button type="button" class="oms-more-row" data-act="pro-curves">
        <span class="oms-more-row-l"><span class="oms-accent-ic">${ICONS.curve}</span><span>Tone Curves</span></span>
      </button>
      <button type="button" class="oms-more-row" data-act="pro-heal">
        <span class="oms-more-row-l"><span class="oms-accent-ic">${ICONS.heal}</span><span>Spot Heal</span></span>
      </button>
      <button type="button" class="oms-more-row" data-act="pro-tone">
        <span class="oms-more-row-l"><span class="oms-accent-ic">${ICONS.sliders}</span><span>Tone &amp; Detail</span></span>
      </button>
      <button type="button" class="oms-more-row" data-act="pro-wheels">
        <span class="oms-more-row-l"><span class="oms-accent-ic">${ICONS.disc}</span><span>Color Wheels &amp; Range</span></span>
      </button>
      <button type="button" class="oms-more-row" data-act="pro-lab">
        <span class="oms-more-row-l"><span class="oms-accent-ic">${ICONS.filmFrame}</span><span>Film Chemistry</span></span>
      </button>
    </div>
    <div class="oms-more-section-lbl">Frame</div>
    <div class="oms-more-list">
      <button type="button" class="oms-more-row" data-act="fav">
        <span class="oms-more-row-l"><span class="${cb.photo.favourite ? 'oms-accent-ic' : ''}">${cb.photo.favourite ? ICONS.heartFill : ICONS.heart}</span><span>${cb.photo.favourite ? 'Remove from favourites' : 'Add to favourites'}</span></span>
      </button>
      <button type="button" class="oms-more-row" data-act="histogram">
        <span class="oms-more-row-l"><span class="${cb.showHistogram ? 'oms-accent-ic' : ''}">${ICONS.histogram}</span><span>Histogram overlay</span></span>
        <span class="oms-more-meta">${cb.showHistogram ? 'On' : 'Off'}</span>
      </button>
      <button type="button" class="oms-more-row" data-act="styles">
        <span class="oms-more-row-l"><span class="oms-accent-ic">${ICONS.palette}</span><span>Interface &amp; toolbar style</span></span>
        <span class="oms-more-badge">${themeName} · ${tbName}</span>
      </button>
      <button type="button" class="oms-more-row" data-act="import">
        <span class="oms-more-row-l"><span class="oms-accent-ic">${ICONS.fileUp}</span><span>Import .cube / .xmp preset</span></span>
        <span class="oms-more-meta">LUT · XMP</span>
      </button>
      <button type="button" class="oms-more-row" data-act="colorcopy">
        <span class="oms-more-row-l">${ICONS.pipette}<span>Color Match</span></span>
        <span class="oms-more-meta">${cb.photo.edits.colorCopy.active ? 'Active' : ''}</span>
      </button>
      <button type="button" class="oms-more-row" data-act="history">
        <span class="oms-more-row-l">${ICONS.history}<span>Edit history</span></span>
        <span class="oms-more-meta tabular-nums">${cb.historyCount}</span>
      </button>
      <button type="button" class="oms-more-row" data-act="copy">
        <span class="oms-more-row-l">${ICONS.copy}<span>Copy edits</span></span>
      </button>
      <button type="button" class="oms-more-row" data-act="paste"${cb.hasCopiedEdits ? '' : ' disabled'}>
        <span class="oms-more-row-l">${ICONS.paste}<span>Paste edits</span></span>
      </button>
      <button type="button" class="oms-more-row oms-danger" data-act="reset">
        <span class="oms-more-row-l">${ICONS.reset}<span>Reset all edits</span></span>
      </button>
    </div>
    <div class="oms-exif-block">
      <h3>Frame details</h3>
      <div class="oms-exif-row"><span>File</span><code>${cb.photo.name}</code></div>
      <div class="oms-exif-row"><span>Dimensions</span><code class="tabular-nums">${cb.dims.width} × ${cb.dims.height}</code></div>
      ${cameraLine ? `<div class="oms-exif-row"><span>Camera</span><code>${cameraLine}</code></div>` : ''}
      ${exposureLine ? `<div class="oms-exif-row"><span>Exposure</span><code class="tabular-nums">${exposureLine}</code></div>` : ''}
      <div class="oms-exif-row"><span>Active edits</span><code class="tabular-nums">${activeCount}</code></div>
    </div>
    <div class="oms-more-backup">
      <button type="button" class="oms-chip-btn" data-act="backup">${ICONS.download}<span>Backup ZIP</span></button>
      <button type="button" class="oms-chip-btn" data-act="restore">${ICONS.fileUp}<span>Restore ZIP</span></button>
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
