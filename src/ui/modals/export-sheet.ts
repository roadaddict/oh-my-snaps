import { registerOverlayClose } from '../close-watcher.ts';
import { ICONS } from '../icons.ts';
import { createHorizontalWheel } from '../tactile-dial.ts';

export interface ExportOptions {
  maxEdge: number; // 0 = full
  format: 'image/jpeg' | 'image/webp' | 'image/png';
  quality: number;
}

const SIZES = [
  { id: 'web', label: 'Web', sub: '1600px', maxEdge: 1600 },
  { id: 'social', label: 'Social', sub: '2048px', maxEdge: 2048 },
  { id: 'full', label: 'Full', sub: 'Original', maxEdge: 0 },
] as const;

const FORMATS: readonly { id: 'image/jpeg' | 'image/webp' | 'image/png'; label: string }[] = [
  { id: 'image/jpeg', label: 'JPEG' },
  { id: 'image/webp', label: 'WebP' },
  { id: 'image/png', label: 'PNG' },
];

export function openExportSheet(
  srcW: number,
  srcH: number,
  onExport: (opts: ExportOptions, mode: 'share' | 'download') => Promise<{ blob: Blob; width: number; height: number }>,
): void {
  document.querySelector('.oms-exp-ov')?.remove();
  let sizeId: 'web' | 'social' | 'full' = 'full';
  let format: 'image/jpeg' | 'image/webp' | 'image/png' = 'image/jpeg';
  let quality = 90;

  const ov = document.createElement('div');
  ov.className = 'oms-modal-ov oms-exp-ov';
  ov.setAttribute('role', 'dialog');
  ov.setAttribute('aria-modal', 'true');
  ov.setAttribute('aria-label', 'Export options');
  const cleanupClose = registerOverlayClose(() => ov.remove());
  const closeSheet = () => {
    cleanupClose();
    ov.remove();
  };

  ov.innerHTML = `<div class="oms-modal-card oms-exp-card">
    <div class="oms-sheet-handle" aria-hidden="true"></div>
    <div class="oms-modal-head oms-exp-head">
      <div class="oms-exp-title-row">
        <h2 class="font-display">Export</h2>
        <span class="oms-exp-hdr-meta tabular-nums" data-meta></span>
      </div>
      <button type="button" class="oms-icon-circle" data-close aria-label="Close export options">${ICONS.x}</button>
    </div>
    <div class="oms-exp-body">
      <div class="oms-exp-res-grid" data-sizes role="group" aria-label="Resolution">
        ${SIZES.map((s) => `<button type="button" class="oms-res-btn${s.id === sizeId ? ' is-on' : ''}" data-sz="${s.id}"><strong>${s.label}</strong><small>${s.sub}</small></button>`).join('')}
      </div>
      <div class="oms-fmt-bar" data-fmts role="group" aria-label="Format">
        ${FORMATS.map((f) => `<button type="button" class="oms-fmt-btn${f.id === format ? ' is-on' : ''}" data-fm="${f.id}">${f.label}</button>`).join('')}
      </div>
      <div class="oms-exp-q-host"></div>
      <div class="oms-exp-actions">
        <button type="button" class="oms-exp-sec-btn" data-save-file>${ICONS.download}<span>Save</span></button>
        <button type="button" class="oms-exp-save-btn" data-save>${ICONS.share}<span>Share</span></button>
      </div>
    </div>
  </div>`;

  const qHost = ov.querySelector<HTMLElement>('.oms-exp-q-host')!;
  const metaEl = ov.querySelector<HTMLElement>('[data-meta]')!;
  const shareBtn = ov.querySelector<HTMLButtonElement>('[data-save]')!;
  const saveFileBtn = ov.querySelector<HTMLButtonElement>('[data-save-file]')!;

  const updateMeta = () => {
    const spec = SIZES.find((s) => s.id === sizeId)!;
    const sc = spec.maxEdge > 0 ? Math.min(1, spec.maxEdge / Math.max(srcW || 1, srcH || 1)) : 1;
    const w = Math.max(1, Math.round((srcW || 1000) * sc));
    const h = Math.max(1, Math.round((srcH || 1000) * sc));
    const bpp = format === 'image/png' ? 1.8 : format === 'image/webp' ? 0.14 + (quality / 100) * 0.22 : 0.22 + (quality / 100) * 0.34;
    const kb = Math.max(18, Math.round((w * h * bpp) / 1024));
    const sizeStr = kb >= 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${kb} KB`;
    metaEl.textContent = `${w}×${h} · ≈ ${sizeStr}`;
    qHost.hidden = format === 'image/png';
  };

  const qualityWheel = createHorizontalWheel({
    label: 'Quality',
    icon: ICONS.sliders,
    dotColor: '#F7F5F0',
    min: 60,
    max: 100,
    step: 5,
    defaultValue: 90,
    value: quality,
    displayScale: 1,
    tickStep: 10,
    minorTicks: 1,
    majorPx: 36,
    signed: false,
    format: (v) => `${Math.round(v)}%`,
    formatTick: (dv) => `${Math.round(dv)}`,
    onInput: (v) => {
      quality = v;
      updateMeta();
    },
  });
  qHost.appendChild(qualityWheel.el);
  updateMeta();

  const runAction = async (mode: 'share' | 'download') => {
    shareBtn.disabled = true;
    saveFileBtn.disabled = true;
    const targetBtn = mode === 'share' ? shareBtn : saveFileBtn;
    targetBtn.innerHTML = `<span>${mode === 'share' ? 'Preparing…' : 'Saving…'}</span>`;
    try {
      const spec = SIZES.find((s) => s.id === sizeId)!;
      await onExport({ maxEdge: spec.maxEdge, format, quality }, mode);
      closeSheet();
    } catch (err) {
      shareBtn.disabled = false;
      saveFileBtn.disabled = false;
      shareBtn.innerHTML = `${ICONS.share}<span>Share</span>`;
      saveFileBtn.innerHTML = `${ICONS.download}<span>Save</span>`;
      metaEl.textContent = err instanceof Error ? err.message : 'Export failed';
    }
  };

  ov.addEventListener('click', async (e) => {
    const t = e.target as HTMLElement;
    if (t === ov || t.closest('[data-close]')) {
      closeSheet();
      return;
    }
    const sz = t.closest<HTMLButtonElement>('[data-sz]')?.dataset.sz as 'web' | 'social' | 'full' | undefined;
    if (sz) {
      sizeId = sz;
      ov.querySelectorAll('[data-sz]').forEach((b) => b.classList.toggle('is-on', b.getAttribute('data-sz') === sz));
      updateMeta();
      return;
    }
    const fm = t.closest<HTMLButtonElement>('[data-fm]')?.dataset.fm as 'image/jpeg' | 'image/webp' | 'image/png' | undefined;
    if (fm) {
      format = fm;
      ov.querySelectorAll('[data-fm]').forEach((b) => b.classList.toggle('is-on', b.getAttribute('data-fm') === fm));
      updateMeta();
      return;
    }
    if (t.closest('[data-save]')) {
      await runAction('share');
      return;
    }
    if (t.closest('[data-save-file]')) {
      await runAction('download');
    }
  });

  document.body.appendChild(ov);
}
