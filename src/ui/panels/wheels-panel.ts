import { clamp, createDefaultWheels, isWheelsModified } from '../../engine/edit-math.ts';
import type { ColorWheels, EditState } from '../../engine/types.ts';
import { ICONS } from '../icons.ts';
import { createHorizontalWheel, fmtDialValue } from '../tactile-dial.ts';

type Zone = 'lift' | 'gamma' | 'gain';

const ZONES: readonly { id: Zone; label: string }[] = [
  { id: 'lift', label: 'Shadows' },
  { id: 'gamma', label: 'Midtones' },
  { id: 'gain', label: 'Highlights' },
];

export interface WheelsPanelHandle {
  el: HTMLElement;
  syncValues: () => void;
}

/** Modeless 3-way HSV color grading wheel with horizontal tactile Luma wheel. */
export function createWheelsPanel(
  getEdits: () => EditState,
  onWheelsChange: (next: ColorWheels, commitLabel?: string) => void,
): WheelsPanelHandle {
  const el = document.createElement('div');
  el.className = 'oms-wheels-panel';

  let zone: Zone = 'lift';

  const zoneMod = (z: Zone) => {
    const zw = getEdits().wheels[z];
    return Math.abs(zw.x) > 0.01 || Math.abs(zw.y) > 0.01 || Math.abs(zw.luma) > 0.1;
  };

  const zoneRow = document.createElement('div');
  zoneRow.className = 'oms-wheels-zone-row oms-fade-on-scrub';
  const zoneTabs = document.createElement('div');
  zoneTabs.className = 'oms-inline-tabs';
  const zoneBtns = new Map<Zone, HTMLButtonElement>();
  for (const z of ZONES) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'oms-cat-tab';
    b.dataset.wheelZone = z.id;
    b.innerHTML = `<span>${z.label}</span><span class="oms-tab-dot"></span>`;
    b.addEventListener('click', () => {
      zone = z.id;
      lumaWheel.setValue(getEdits().wheels[zone].luma);
      drawWheel();
    });
    zoneTabs.appendChild(b);
    zoneBtns.set(z.id, b);
  }

  const resetAllBtn = document.createElement('button');
  resetAllBtn.type = 'button';
  resetAllBtn.className = 'oms-inline-reset';
  resetAllBtn.setAttribute('aria-label', 'Reset color wheels');
  resetAllBtn.innerHTML = ICONS.resetSmall;
  resetAllBtn.hidden = true;
  resetAllBtn.addEventListener('click', () => {
    onWheelsChange(createDefaultWheels(), 'Reset wheels');
    lumaWheel.setValue(0);
    drawWheel();
  });

  zoneRow.append(zoneTabs, resetAllBtn);

  const body = document.createElement('div');
  body.className = 'oms-wheels-body';

  const cv = document.createElement('canvas');
  cv.className = 'oms-wheel-canvas oms-fade-on-scrub';
  cv.width = 112;
  cv.height = 112;

  const rightCol = document.createElement('div');
  rightCol.className = 'oms-wheels-right';

  const metaRow = document.createElement('div');
  metaRow.className = 'oms-wheel-meta-row oms-fade-on-scrub';
  const tintLabel = document.createElement('span');
  tintLabel.className = 'oms-wheel-tint tabular-nums';
  const zoneResetBtn = document.createElement('button');
  zoneResetBtn.type = 'button';
  zoneResetBtn.className = 'oms-preset-chip';
  zoneResetBtn.textContent = 'Reset zone';
  zoneResetBtn.hidden = true;
  metaRow.append(tintLabel, zoneResetBtn);

  const lumaWheel = createHorizontalWheel({
    label: 'Luma',
    icon: ICONS.sunSm,
    min: -50,
    max: 50,
    step: 2.5,
    defaultValue: 0,
    value: getEdits().wheels[zone].luma,
    displayScale: 0.5,
    tickStep: 50,
    minorTicks: 1,
    majorPx: 28,
    signed: true,
    format: (v) => fmtDialValue(v, 0.5, true),
    onInput: (val) => {
      const w = getEdits().wheels;
      onWheelsChange({ ...w, [zone]: { ...w[zone], luma: val } });
      syncMeta();
    },
    onCommit: (val) => {
      const w = getEdits().wheels;
      onWheelsChange({ ...w, [zone]: { ...w[zone], luma: val } }, `Wheel ${zone} luma`);
      syncMeta();
    },
  });

  const ccNote = document.createElement('span');
  ccNote.className = 'oms-wheel-cc-note oms-fade-on-scrub';
  ccNote.hidden = true;

  rightCol.append(metaRow, lumaWheel.el, ccNote);
  body.append(cv, rightCol);

  const syncMeta = () => {
    const edits = getEdits();
    const zw = edits.wheels[zone];
    const pct = Math.round(Math.min(1, Math.hypot(zw.x, zw.y)) * 100);
    tintLabel.textContent = `Tint ${pct}%`;
    zoneResetBtn.hidden = !zoneMod(zone);
    resetAllBtn.hidden = !isWheelsModified(edits.wheels);
    const cc = edits.colorCopy;
    ccNote.hidden = !cc.active;
    if (cc.active) {
      ccNote.textContent = `Layered with Color Match (${cc.sourceName} · ${Math.round(cc.strength)}%)`;
    }
    for (const z of ZONES) {
      const b = zoneBtns.get(z.id)!;
      b.classList.toggle('is-active', z.id === zone);
      b.classList.toggle('is-mod', zoneMod(z.id));
    }
  };

  const drawWheel = () => {
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const size = 112;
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

    ctx.beginPath();
    ctx.moveTo(cx - (R - 12), cy);
    ctx.lineTo(cx + (R - 12), cy);
    ctx.moveTo(cx, cy - (R - 12));
    ctx.lineTo(cx, cy + (R - 12));
    ctx.stroke();

    const zw = getEdits().wheels[zone];
    const px = cx + zw.x * (R * 0.88);
    const py = cy - zw.y * (R * 0.88);

    ctx.strokeStyle = 'rgba(255,255,255,0.6)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(px, py);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(px, py, 8.5, 0, Math.PI * 2);
    ctx.fillStyle = '#F7F5F0';
    ctx.fill();
    ctx.strokeStyle = '#050507';
    ctx.lineWidth = 2;
    ctx.stroke();

    syncMeta();
  };

  let dragging = false;
  let dirty = false;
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
    dirty = true;
    drawWheel();
  };

  cv.addEventListener('pointerdown', (e) => {
    dragging = true;
    dirty = false;
    cv.setPointerCapture(e.pointerId);
    applyPointer(e);
  });
  cv.addEventListener('pointermove', (e) => {
    if (dragging) applyPointer(e);
  });
  const endDrag = () => {
    if (!dragging) return;
    dragging = false;
    if (dirty) {
      dirty = false;
      onWheelsChange(getEdits().wheels, `Color wheel (${zone})`);
    }
  };
  cv.addEventListener('pointerup', endDrag);
  cv.addEventListener('pointercancel', endDrag);
  cv.addEventListener('dblclick', () => {
    const w = getEdits().wheels;
    onWheelsChange({ ...w, [zone]: { ...w[zone], x: 0, y: 0 } }, `Reset ${zone} tint`);
    drawWheel();
  });

  zoneResetBtn.addEventListener('click', () => {
    const w = getEdits().wheels;
    onWheelsChange({ ...w, [zone]: { x: 0, y: 0, luma: 0 } }, `Reset ${zone} wheel`);
    lumaWheel.setValue(0);
    drawWheel();
  });

  el.append(zoneRow, body);
  drawWheel();

  return {
    el,
    syncValues() {
      lumaWheel.setValue(getEdits().wheels[zone].luma);
      drawWheel();
    },
  };
}
