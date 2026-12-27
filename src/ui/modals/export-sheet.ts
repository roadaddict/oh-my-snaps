import { ICONS } from '../icons.ts';
import { createVernier } from '../vernier.ts';

export interface ExportOptions {
  maxEdge: number; // 0 = full
  format: 'image/jpeg' | 'image/webp' | 'image/png';
  quality: number;
}

const SIZES = [
  { id: 'web', label: 'Web', sub: '1600px', maxEdge: 1600 },
  { id: 'social', label: 'Social', sub: '2048px', maxEdge: 2048 },
  { id: 'full', label: 'Full size', sub: 'Original', maxEdge: 0 },
] as const;

const FORMATS: readonly { id: 'image/jpeg' | 'image/webp' | 'image/png'; label: string }[] = [
  { id: 'image/jpeg', label: 'JPEG' },
  { id: 'image/webp', label: 'WebP' },
  { id: 'image/png', label: 'PNG' },
];

export function openExportSheet(
  srcW: number,
  srcH: number,
  onExport: (opts: ExportOptions) => Promise<{ blob: Blob; width: number; height: number }>,
): void {
  document.querySelector('.oms-exp-ov')?.remove();
  let sizeId: 'web' | 'social' | 'full' = 'full';
  let format: 'image/jpeg' | 'image/webp' | 'image/png' = 'image/jpeg';
  let quality = 92;

  const ov = document.createElement('div');
  ov.className = 'oms-modal-ov oms-exp-ov';
  ov.setAttribute('role', 'dialog');
  ov.setAttribute('aria-modal', 'true');
  ov.setAttribute('aria-label', 'Export photo');

  ov.innerHTML = `<div class="oms-modal-card">
    <div class="oms-sheet-handle" aria-hidden="true"></div>
    <div class="oms-modal-head">
      <div>
        <h2 class="font-display">Export photo</h2>
        <p class="oms-exp-hdr-meta tabular-nums" data-meta></p>
      </div>
      <button type="button" class="oms-icon-circle" data-close aria-label="Close export">${ICONS.x}</button>
    </div>
    <div class="oms-exp-body">
      <div class="oms-exp-group">
        <span class="oms-sec-label">RESOLUTION</span>
        <div class="oms-exp-res-grid" data-sizes>
          ${SIZES.map((s) => `<button type="button" class="oms-res-btn${s.id === sizeId ? ' is-on' : ''}" data-sz="${s.id}"><strong>${s.label}</strong><small>${s.sub}</small></button>`).join('')}
        </div>
      </div>
      <div class="oms-exp-group">
        <span class="oms-sec-label">FORMAT</span>
        <div class="oms-fmt-bar" data-fmts>
          ${FORMATS.map((f) => `<button type="button" class="oms-fmt-btn${f.id === format ? ' is-on' : ''}" data-fm="${f.id}">${f.label}</button>`).join('')}
        </div>
      </div>
      <div class="oms-exp-q-host"></div>
      <button type="button" class="oms-exp-save-btn" data-save>${ICONS.download}<span>Save Photo</span></button>
    </div>
  </div>`;

  const qHost = ov.querySelector<HTMLElement>('.oms-exp-q-host')!;
  const metaEl = ov.querySelector<HTMLElement>('[data-meta]')!;
  const saveBtn = ov.querySelector<HTMLButtonElement>('[data-save]')!;

  const updateMeta = () => {
    const spec = SIZES.find((s) => s.id === sizeId)!;
    const sc = spec.maxEdge > 0 ? Math.min(1, spec.maxEdge / Math.max(srcW || 1, srcH || 1)) : 1;
    const w = Math.max(1, Math.round((srcW || 1000) * sc));
    const h = Math.max(1, Math.round((srcH || 1000) * sc));
    const bpp = format === 'image/png' ? 1.8 : format === 'image/webp' ? 0.14 + (quality / 100) * 0.22 : 0.22 + (quality / 100) * 0.34;
    const kb = Math.max(18, Math.round((w * h * bpp) / 1024));
    const sizeStr = kb >= 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${kb} KB`;
    metaEl.textContent = `${w} × ${h} px · ≈ ${sizeStr}`;
    qHost.hidden = format === 'image/png';
  };

  const dial = createVernier({
    label: 'QUALITY',
    min: 60,
    max: 100,
    step: 1,
    defaultValue: 92,
    value: quality,
    format: (v) => `${Math.round(v)}%`,
    onInput: (v) => {
      quality = v;
      updateMeta();
    },
  });
  qHost.appendChild(dial.el);
  updateMeta();

  ov.addEventListener('click', async (e) => {
    const t = e.target as HTMLElement;
    if (t === ov || t.closest('[data-close]')) {
      ov.remove();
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
      saveBtn.disabled = true;
      saveBtn.innerHTML = '<span>Rendering full resolution…</span>';
      try {
        const spec = SIZES.find((s) => s.id === sizeId)!;
        await onExport({ maxEdge: spec.maxEdge, format, quality });
        ov.remove();
      } catch (err) {
        saveBtn.disabled = false;
        saveBtn.innerHTML = `${ICONS.download}<span>Save Photo</span>`;
        metaEl.textContent = err instanceof Error ? err.message : 'Export failed';
      }
    }
  });

  document.body.appendChild(ov);
}
