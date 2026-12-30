import { computeColorCopyFromPixels, createDefaultColorCopy } from '../../engine/edit-math.ts';
import { getPhotoOriginalBlob, getPhotoThumbUrl } from '../../engine/library-store.ts';
import type { ColorCopyGrade, PhotoRecord } from '../../engine/types.ts';
import { ICONS } from '../icons.ts';
import { createHorizontalWheel } from '../tactile-dial.ts';

export function openColorCopyModal(
  currentPhotoId: string,
  library: readonly PhotoRecord[],
  initialGrade: ColorCopyGrade,
  onApply: (grade: ColorCopyGrade) => void,
): void {
  document.querySelector('.oms-cc-ov')?.remove();
  let grade: ColorCopyGrade = { ...initialGrade };
  const candidates = library.filter((p) => !p.trashedAt && p.id !== currentPhotoId);

  const ov = document.createElement('div');
  ov.className = 'oms-modal-ov oms-cc-ov';
  ov.setAttribute('role', 'dialog');
  ov.setAttribute('aria-modal', 'true');
  ov.setAttribute('aria-label', 'Color Match');

  ov.innerHTML = `<div class="oms-modal-card">
    <div class="oms-modal-head">
      <h2 class="font-display">Color Match</h2>
      <button type="button" class="oms-icon-circle" data-close aria-label="Close color match">${ICONS.x}</button>
    </div>
    <p class="oms-modal-sub" style="padding:0 18px 10px">Tap any frame to match its tonal &amp; color signature.</p>
    <div class="oms-cc-grid"></div>
    <div class="oms-cc-dial-host"></div>
    <div class="oms-modal-foot">
      <button type="button" class="oms-preset-chip oms-danger" data-clear>Clear</button>
      <button type="button" class="oms-export-pill" data-apply>${ICONS.check} Apply</button>
    </div>
  </div>`;

  const grid = ov.querySelector<HTMLElement>('.oms-cc-grid')!;
  const dialHost = ov.querySelector<HTMLElement>('.oms-cc-dial-host')!;

  const dial = createHorizontalWheel({
    label: 'Match',
    icon: ICONS.droplet,
    dotColor: '#F7F5F0',
    min: 0,
    max: 100,
    step: 5,
    defaultValue: 75,
    value: grade.strength,
    displayScale: 1,
    tickStep: 20,
    minorTicks: 1,
    majorPx: 36,
    signed: false,
    format: (v) => `${Math.round(v)}%`,
    formatTick: (dv) => `${Math.round(dv)}`,
    onInput: (v) => {
      grade = { ...grade, strength: v };
    },
  });
  dialHost.appendChild(dial.el);

  const closeModal = () => {
    ov.remove();
  };

  for (const p of candidates) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `oms-cc-tile${grade.active && grade.sourceName === p.name ? ' is-sel' : ''}`;
    const img = document.createElement('img');
    img.alt = p.name;
    if (p.isSample && p.sampleUrl) img.src = p.sampleUrl;
    else void getPhotoThumbUrl(p).then((u) => { if (u) img.src = u; });
    const nm = document.createElement('span');
    nm.textContent = p.name;
    b.append(img, nm);
    b.addEventListener('click', async () => {
      try {
        const blob = await getPhotoOriginalBlob(p);
        const bmp = await createImageBitmap(blob);
        const cv = document.createElement('canvas');
        const sc = Math.min(1, 128 / Math.max(bmp.width, bmp.height));
        cv.width = Math.max(1, Math.round(bmp.width * sc));
        cv.height = Math.max(1, Math.round(bmp.height * sc));
        const ctx = cv.getContext('2d', { willReadFrequently: true });
        if (ctx) {
          ctx.drawImage(bmp, 0, 0, cv.width, cv.height);
          const px = ctx.getImageData(0, 0, cv.width, cv.height).data;
          const computed = computeColorCopyFromPixels(px, p.name);
          grade = { ...computed, strength: grade.strength };
        }
        bmp.close();
        grid.querySelectorAll('.oms-cc-tile').forEach((n) => n.classList.toggle('is-sel', n === b));
      } catch {
        // ignore read error
      }
    });
    grid.appendChild(b);
  }

  ov.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t === ov || t.closest('[data-close]')) {
      closeModal();
      return;
    }
    if (t.closest('[data-clear]')) {
      onApply(createDefaultColorCopy());
      closeModal();
      return;
    }
    if (t.closest('[data-apply]')) {
      onApply(grade);
      closeModal();
    }
  });

  document.body.appendChild(ov);
}
