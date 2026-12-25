import { clamp, createDefaultWheels, isWheelsModified } from '../../engine/edit-math.ts';
import type { ColorWheels, EditState } from '../../engine/types.ts';
import { ICONS } from '../icons.ts';
import { createParamStrip } from '../param-strip.ts';
import { createVernier, formatSigned } from '../vernier.ts';

type Zone = 'lift' | 'gamma' | 'gain';

const ZONES: readonly { id: Zone; label: string }[] = [
  { id: 'lift', label: 'Shadows' },
  { id: 'gamma', label: 'Midtones' },
  { id: 'gain', label: 'Highlights' },
];

/** Single interactive HSV grading wheel matching ColorWheelsEditor.tsx & Screenshot 13.10.21. */
export function createWheelsPanel(
  getEdits: () => EditState,
  onWheelsChange: (next: ColorWheels) => void,
  onCancel: () => void,
  onDone: () => void,
): HTMLElement {
  const el = document.createElement('div');
  el.className = 'oms-subsheet oms-wheels-panel';

  let zone: Zone = 'lift';

  const zoneMod = (z: Zone) => {
    const zw = getEdits().wheels[z];
    return Math.abs(zw.x) > 0.01 || Math.abs(zw.y) > 0.01 || Math.abs(zw.luma) > 0.1;
  };

  const strip = createParamStrip(
    ZONES.map((z) => ({
      key: z.id,
      label: z.label,
      isModified: () => zoneMod(z.id),
      displayValue: () => {
        const zw = getEdits().wheels[z.id];
        const pct = Math.round(Math.min(1, Math.hypot(zw.x, zw.y)) * 100);
        return pct > 0 ? `${pct}%` : formatSigned(zw.luma);
      },
    })),
    zone,
    (nextKey) => {
      zone = nextKey as Zone;
      lumaDial.setValue(getEdits().wheels[zone].luma);
      drawWheel();
    },
  );
  strip.el.classList.add('is-grid-3');

  const body = document.createElement('div');
  body.className = 'oms-wheels-body oms-fade-on-scrub';

  const cv = document.createElement('canvas');
  cv.className = 'oms-wheel-canvas';
  cv.width = 116;
  cv.height = 116;

  const rightCol = document.createElement('div');
  rightCol.className = 'oms-wheels-right';

  const metaRow = document.createElement('div');
  metaRow.className = 'oms-wheel-meta-row';
  const tintLabel = document.createElement('span');
  tintLabel.className = 'oms-wheel-tint tabular-nums';
  const zoneResetBtn = document.createElement('button');
  zoneResetBtn.type = 'button';
  zoneResetBtn.className = 'oms-wheel-reset-btn';
  zoneResetBtn.innerHTML = `${ICONS.resetSmall}<span>Reset</span>`;
  zoneResetBtn.hidden = true;
  metaRow.append(tintLabel, zoneResetBtn);

  const footer = document.createElement('div');
  footer.className = 'oms-sub-footer oms-fade-on-scrub';
  footer.innerHTML = `
    <button type="button" class="oms-foot-cancel" data-cancel>${ICONS.x} Cancel</button>
    <span class="oms-foot-center">
      <span class="oms-foot-title">WHEELS</span>
      <button type="button" class="oms-foot-reset" data-reset aria-label="Reset wheels" hidden>${ICONS.reset}</button>
    </span>
    <button type="button" class="oms-foot-done" data-done>${ICONS.check} Done</button>`;
  const resetAllBtn = footer.querySelector<HTMLButtonElement>('[data-reset]')!;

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
      syncMeta();
    },
  });

  rightCol.append(metaRow, lumaDial.el);
  body.append(cv, rightCol);

  const syncMeta = () => {
    const zw = getEdits().wheels[zone];
    const pct = Math.round(Math.min(1, Math.hypot(zw.x, zw.y)) * 100);
    tintLabel.textContent = `Tint ${pct}%`;
    zoneResetBtn.hidden = !zoneMod(zone);
    resetAllBtn.hidden = !isWheelsModified(getEdits().wheels);
    strip.sync(zone);
  };

  const drawWheel = () => {
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const size = 116;
    if (cv.width !== size * dpr || cv.height !== size * dpr) {
      cv.width = size * dpr;
      cv.height = size * dpr;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);
    const cx = size / 2;
    const cy = size / 2;
    const R = size / 2 - 2;

    if (typeof ctx.createConicGradient === 'function') {
      const g = ctx.createConicGradient(Math.PI / 2, cx, cy);
      const stops = ['#EF4444', '#F59E0B', '#22C55E', '#06B6D4', '#3B82F6', '#A855F7', '#EF4444'];
      stops.forEach((col, i) => g.addColorStop(i / (stops.length - 1), col));
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, Math.PI * 2);
      ctx.clip();
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, size, size);
      const rg = ctx.createRadialGradient(cx, cy, 0, cx, cy, R);
      rg.addColorStop(0, 'rgba(24,24,30,0.92)');
      rg.addColorStop(0.65, 'rgba(24,24,30,0.22)');
      rg.addColorStop(1, 'rgba(24,24,30,0)');
      ctx.fillStyle = rg;
      ctx.fillRect(0, 0, size, size);
      ctx.restore();
    }

    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.stroke();

    // Inset crosshairs
    ctx.beginPath();
    ctx.moveTo(cx - (R - 12), cy);
    ctx.lineTo(cx + (R - 12), cy);
    ctx.moveTo(cx, cy - (R - 12));
    ctx.lineTo(cx, cy + (R - 12));
    ctx.stroke();

    const zw = getEdits().wheels[zone];
    const px = cx + zw.x * (R * 0.88);
    const py = cy - zw.y * (R * 0.88);

    // Vector line from center to puck
    ctx.strokeStyle = 'rgba(255,255,255,0.6)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(px, py);
    ctx.stroke();

    // 20px ivory puck with 2px dark border
    ctx.beginPath();
    ctx.arc(px, py, 9, 0, Math.PI * 2);
    ctx.fillStyle = '#F7F5F0';
    ctx.fill();
    ctx.strokeStyle = '#050507';
    ctx.lineWidth = 2;
    ctx.stroke();

    syncMeta();
  };

  let dragging = false;
  const applyPointer = (e: PointerEvent) => {
    const r = cv.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const R = r.width * 0.46;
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
    onWheelsChange({ ...w, [zone]: { ...w[zone], x: 0, y: 0 } });
    drawWheel();
  });

  zoneResetBtn.addEventListener('click', () => {
    const w = getEdits().wheels;
    onWheelsChange({ ...w, [zone]: { x: 0, y: 0, luma: 0 } });
    lumaDial.setValue(0);
    drawWheel();
  });

  footer.querySelector('[data-cancel]')?.addEventListener('click', onCancel);
  footer.querySelector('[data-done]')?.addEventListener('click', onDone);
  resetAllBtn.addEventListener('click', () => {
    onWheelsChange(createDefaultWheels());
    lumaDial.setValue(0);
    drawWheel();
  });

  el.append(strip.el, body, footer);
  drawWheel();
  return el;
}
