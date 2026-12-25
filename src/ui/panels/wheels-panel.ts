import { clamp, createDefaultWheels } from '../../engine/edit-math.ts';
import type { ColorWheels, EditState } from '../../engine/types.ts';
import { ICONS } from '../icons.ts';
import { createVernier, formatSigned } from '../vernier.ts';

type Zone = 'lift' | 'gamma' | 'gain';

const ZONES: readonly { id: Zone; label: string }[] = [
  { id: 'lift', label: 'Shadows' },
  { id: 'gamma', label: 'Midtones' },
  { id: 'gain', label: 'Highlights' },
];

/** Single interactive HSV grading wheel matching reference Screenshot 13.10.21. */
export function createWheelsPanel(
  getEdits: () => EditState,
  onWheelsChange: (next: ColorWheels) => void,
  onCancel: () => void,
  onDone: () => void,
): HTMLElement {
  const el = document.createElement('div');
  el.className = 'oms-subsheet oms-wheels-panel';

  let zone: Zone = 'lift';

  const tabsRow = document.createElement('div');
  tabsRow.className = 'oms-cat-row oms-wheels-tabs oms-fade-on-scrub';

  const body = document.createElement('div');
  body.className = 'oms-wheels-body oms-fade-on-scrub';

  const cv = document.createElement('canvas');
  cv.className = 'oms-wheel-canvas';
  cv.width = 116;
  cv.height = 116;

  const rightCol = document.createElement('div');
  rightCol.className = 'oms-wheels-right';

  const tintLabel = document.createElement('div');
  tintLabel.className = 'oms-wheel-tint tabular-nums';

  const lumaDial = createVernier({
    label: 'LUMA',
    min: -50,
    max: 50,
    step: 1,
    defaultValue: 0,
    value: getEdits().wheels[zone].luma,
    compact: true,
    format: (v) => formatSigned(v),
    onInput: (val) => {
      const w = getEdits().wheels;
      onWheelsChange({ ...w, [zone]: { ...w[zone], luma: val } });
    },
  });

  rightCol.append(tintLabel, lumaDial.el);
  body.append(cv, rightCol);

  const drawWheel = () => {
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const size = 104;
    if (cv.width !== size * dpr || cv.height !== size * dpr) {
      cv.width = size * dpr;
      cv.height = size * dpr;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);
    const cx = size / 2;
    const cy = size / 2;
    const R = size / 2 - 3;

    if (typeof ctx.createConicGradient === 'function') {
      const g = ctx.createConicGradient(0, cx, cy);
      for (let i = 0; i <= 12; i++) {
        g.addColorStop(i / 12, `hsl(${i * 30}, 78%, 58%)`);
      }
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, Math.PI * 2);
      ctx.clip();
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, size, size);
      const rg = ctx.createRadialGradient(cx, cy, 0, cx, cy, R);
      rg.addColorStop(0, 'rgba(60,64,74,0.92)');
      rg.addColorStop(1, 'rgba(20,22,28,0)');
      ctx.fillStyle = rg;
      ctx.fillRect(0, 0, size, size);
      ctx.restore();
    }

    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.stroke();

    // Crosshairs
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.beginPath();
    ctx.moveTo(cx - R, cy);
    ctx.lineTo(cx + R, cy);
    ctx.moveTo(cx, cy - R);
    ctx.lineTo(cx, cy + R);
    ctx.stroke();

    const zw = getEdits().wheels[zone];
    const px = cx + zw.x * (R - 6);
    const py = cy - zw.y * (R - 6);
    ctx.beginPath();
    ctx.arc(px, py, 7, 0, Math.PI * 2);
    ctx.fillStyle = '#F7F5F0';
    ctx.fill();
    ctx.strokeStyle = '#08080c';
    ctx.lineWidth = 2;
    ctx.stroke();

    const pct = Math.round(Math.min(1, Math.hypot(zw.x, zw.y)) * 100);
    tintLabel.textContent = `Tint ${pct}%`;
  };

  let dragging = false;
  const applyPointer = (e: PointerEvent) => {
    const r = cv.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const R = r.width / 2 - 6;
    let x = (e.clientX - cx) / R;
    let y = -(e.clientY - cy) / R;
    const mag = Math.hypot(x, y);
    if (mag > 1) {
      x /= mag;
      y /= mag;
    }
    const w = getEdits().wheels;
    onWheelsChange({ ...w, [zone]: { ...w[zone], x: clamp(x, -1, 1), y: clamp(y, -1, 1) } });
    drawWheel();
  };

  cv.addEventListener('pointerdown', (e) => {
    dragging = true;
    cv.setPointerCapture(e.pointerId);
    applyPointer(e);
  });
  cv.addEventListener('pointermove', (e) => {
    if (dragging) applyPointer(e);
  });
  cv.addEventListener('pointerup', () => (dragging = false));
  cv.addEventListener('pointercancel', () => (dragging = false));
  cv.addEventListener('dblclick', () => {
    const w = getEdits().wheels;
    onWheelsChange({ ...w, [zone]: { x: 0, y: 0, luma: 0 } });
    lumaDial.setValue(0);
    drawWheel();
  });

  for (const z of ZONES) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `oms-cat-tab${z.id === zone ? ' is-active' : ''}`;
    b.dataset.wheelZone = z.id;
    b.innerHTML = `<span>${z.label}</span><span class="oms-tab-dot"></span>`;
    b.addEventListener('click', () => {
      zone = z.id;
      tabsRow.querySelectorAll('.oms-cat-tab').forEach((n) => n.classList.toggle('is-active', n === b));
      lumaDial.setValue(getEdits().wheels[zone].luma);
      drawWheel();
    });
    tabsRow.appendChild(b);
  }

  const footer = document.createElement('div');
  footer.className = 'oms-sub-footer oms-fade-on-scrub';
  footer.innerHTML = `
    <button type="button" class="oms-foot-cancel" data-cancel>${ICONS.x} Cancel</button>
    <span class="oms-foot-center">
      <span class="oms-foot-title">WHEELS</span>
      <button type="button" class="oms-foot-reset" data-reset aria-label="Reset wheels">${ICONS.reset}</button>
    </span>
    <button type="button" class="oms-foot-done" data-done>${ICONS.check} Done</button>`;

  footer.querySelector('[data-cancel]')?.addEventListener('click', onCancel);
  footer.querySelector('[data-done]')?.addEventListener('click', onDone);
  footer.querySelector('[data-reset]')?.addEventListener('click', () => {
    onWheelsChange(createDefaultWheels());
    lumaDial.setValue(0);
    drawWheel();
  });

  el.append(tabsRow, body, footer);
  drawWheel();
  return el;
}
