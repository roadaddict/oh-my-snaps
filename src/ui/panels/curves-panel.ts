import { curveEval } from '../../engine/fxr-webgl.js';
import { clamp, createDefaultCurves, isAnyCurveModified, isCurveModified } from '../../engine/edit-math.ts';
import type { CurveChannelId, CurvePoint, EditState, ToneCurves } from '../../engine/types.ts';
import { ICONS } from '../icons.ts';

const CHANNELS: readonly { id: CurveChannelId; label: string; color: string }[] = [
  { id: 'rgb', label: 'RGB', color: '#F7F5F0' },
  { id: 'red', label: 'Red', color: '#F0645E' },
  { id: 'green', label: 'Green', color: '#58CE78' },
  { id: 'blue', label: 'Blue', color: '#6AA4FF' },
];

const PRESETS: readonly { label: string; pts: CurvePoint[] }[] = [
  { label: 'Linear', pts: [{ x: 0, y: 0 }, { x: 1, y: 1 }] },
  { label: 'S-Curve', pts: [{ x: 0, y: 0 }, { x: 0.25, y: 0.2 }, { x: 0.75, y: 0.8 }, { x: 1, y: 1 }] },
  { label: 'Matte', pts: [{ x: 0, y: 0.08 }, { x: 0.25, y: 0.24 }, { x: 0.75, y: 0.76 }, { x: 1, y: 0.94 }] },
  { label: 'Punch', pts: [{ x: 0, y: 0 }, { x: 0.22, y: 0.14 }, { x: 0.5, y: 0.52 }, { x: 0.78, y: 0.86 }, { x: 1, y: 1 }] },
];

const PAD = 12;
const GRAB_RADIUS = 22;
const DELETE_MARGIN = 28;

export interface CurvesPanelHandle {
  el: HTMLElement;
  redraw: () => void;
  dispose: () => void;
}

/**
 * Modeless, full-width HiDPI canvas Tone Curve editor with 12px inner padding so corner points
 * are never clipped and pointer coordinates map 1:1 to rendered pixels.
 */
export function createCurvesPanel(
  getEdits: () => EditState,
  onCurvesChange: (next: ToneCurves, commitLabel?: string) => void,
  getLumaHistogram?: () => number[],
): CurvesPanelHandle {
  const el = document.createElement('div');
  el.className = 'oms-curves-panel oms-fade-on-scrub';

  let activeCh: CurveChannelId = 'rgb';

  const topRow = document.createElement('div');
  topRow.className = 'oms-curves-top';

  const chTabs = document.createElement('div');
  chTabs.className = 'oms-inline-tabs';
  const chBtns = new Map<CurveChannelId, HTMLButtonElement>();

  const rightActs = document.createElement('div');
  rightActs.className = 'oms-curves-acts';
  const presetRow = document.createElement('div');
  presetRow.className = 'oms-inline-presets';

  const resetBtn = document.createElement('button');
  resetBtn.type = 'button';
  resetBtn.className = 'oms-inline-reset';
  resetBtn.setAttribute('aria-label', 'Reset curve channel');
  resetBtn.innerHTML = ICONS.resetSmall;
  resetBtn.hidden = true;

  rightActs.append(presetRow, resetBtn);
  topRow.append(chTabs, rightActs);

  const canvasWrap = document.createElement('div');
  canvasWrap.className = 'oms-curves-canvas-wrap';
  const cv = document.createElement('canvas');
  cv.className = 'oms-curves-canvas';
  cv.setAttribute('aria-label', 'Tone curve editor');
  canvasWrap.appendChild(cv);

  const zonesRow = document.createElement('div');
  zonesRow.className = 'oms-curves-zones';
  zonesRow.innerHTML = '<span>BLACKS</span><span>SHADOWS</span><span>MIDS</span><span>HIGHS</span><span>WHITES</span>';

  let cssW = 320;
  let cssH = 140;

  const measure = () => {
    const r = canvasWrap.getBoundingClientRect();
    if (r.width > 16) cssW = Math.round(r.width);
    if (r.height > 16) cssH = Math.round(r.height);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pw = Math.max(1, Math.round(cssW * dpr));
    const ph = Math.max(1, Math.round(cssH * dpr));
    if (cv.width !== pw || cv.height !== ph) {
      cv.width = pw;
      cv.height = ph;
    }
    return dpr;
  };

  const toCanvas = (p: CurvePoint) => ({
    x: PAD + p.x * Math.max(1, cssW - PAD * 2),
    y: PAD + (1 - p.y) * Math.max(1, cssH - PAD * 2),
  });

  const fromClient = (e: PointerEvent) => {
    const r = cv.getBoundingClientRect();
    const plotW = Math.max(1, r.width - PAD * 2);
    const plotH = Math.max(1, r.height - PAD * 2);
    const rx = e.clientX - r.left;
    const ry = e.clientY - r.top;
    const outDist = Math.max(
      PAD - rx,
      rx - (r.width - PAD),
      PAD - ry,
      ry - (r.height - PAD),
    );
    return {
      x: clamp((rx - PAD) / plotW, 0, 1),
      y: clamp(1 - (ry - PAD) / plotH, 0, 1),
      px: rx,
      py: ry,
      outDist,
    };
  };

  const draw = () => {
    const dpr = measure();
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);

    const plotW = Math.max(1, cssW - PAD * 2);
    const plotH = Math.max(1, cssH - PAD * 2);

    // Subtle dark recessed plot box
    ctx.fillStyle = 'rgba(255, 255, 255, 0.035)';
    ctx.fillRect(PAD, PAD, plotW, plotH);

    // Translucent live luma histogram backdrop
    const hist = getLumaHistogram?.();
    if (hist && hist.length >= 16) {
      ctx.beginPath();
      ctx.moveTo(PAD, PAD + plotH);
      for (let i = 0; i < hist.length; i++) {
        const x = PAD + (i / (hist.length - 1)) * plotW;
        const y = PAD + plotH - clamp(hist[i], 0, 1) * (plotH - 6);
        ctx.lineTo(x, y);
      }
      ctx.lineTo(PAD + plotW, PAD + plotH);
      ctx.closePath();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.fill();
    }

    // 4x4 grid lines
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.07)';
    ctx.lineWidth = 1;
    for (const f of [0, 0.25, 0.5, 0.75, 1]) {
      const gx = Math.round(PAD + f * plotW) + 0.5;
      const gy = Math.round(PAD + f * plotH) + 0.5;
      ctx.beginPath();
      ctx.moveTo(gx, PAD);
      ctx.lineTo(gx, PAD + plotH);
      ctx.moveTo(PAD, gy);
      ctx.lineTo(PAD + plotW, gy);
      ctx.stroke();
    }

    // Diagonal identity baseline
    ctx.save();
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.beginPath();
    ctx.moveTo(PAD, PAD + plotH);
    ctx.lineTo(PAD + plotW, PAD);
    ctx.stroke();
    ctx.restore();

    const curves = getEdits().curves;
    // Draw inactive modified curves subtly for context
    for (const ch of CHANNELS) {
      const mod = isCurveModified(curves[ch.id]);
      const btn = chBtns.get(ch.id);
      if (btn) {
        btn.classList.toggle('is-active', ch.id === activeCh);
        btn.classList.toggle('is-mod', mod);
      }
      if (ch.id === activeCh || !mod) continue;
      const evalOther = curveEval([...curves[ch.id]].sort((a, b) => a.x - b.x).map((p) => [p.x, p.y]));
      ctx.save();
      ctx.globalAlpha = 0.35;
      ctx.strokeStyle = ch.color;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      for (let i = 0; i <= 56; i++) {
        const x = i / 56;
        const pt = toCanvas({ x, y: clamp(evalOther(x), 0, 1) });
        if (i === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Active spline
    const pts = [...curves[activeCh]].sort((a, b) => a.x - b.x);
    const evalFn = curveEval(pts.map((p) => [p.x, p.y]));
    const color = CHANNELS.find((c) => c.id === activeCh)!.color;

    ctx.strokeStyle = color;
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let i = 0; i <= 64; i++) {
      const x = i / 64;
      const pt = toCanvas({ x, y: clamp(evalFn(x), 0, 1) });
      if (i === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    }
    ctx.stroke();

    // Control handles
    for (const p of pts) {
      const cp = toCanvas(p);
      ctx.beginPath();
      ctx.arc(cp.x, cp.y, 5.8, 0, Math.PI * 2);
      ctx.fillStyle = '#0B0B0E';
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    resetBtn.hidden = !isAnyCurveModified(curves);
  };

  for (const ch of CHANNELS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `oms-cat-tab oms-curve-ch${ch.id === activeCh ? ' is-active' : ''}`;
    b.dataset.curveCh = ch.id;
    b.innerHTML = `<span>${ch.label}</span><span class="oms-tab-dot" style="background:${ch.color}"></span>`;
    b.addEventListener('click', () => {
      activeCh = ch.id;
      draw();
    });
    chTabs.appendChild(b);
    chBtns.set(ch.id, b);
  }

  for (const pr of PRESETS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'oms-preset-chip';
    b.textContent = pr.label;
    b.addEventListener('click', () => {
      const cur = getEdits().curves;
      onCurvesChange({ ...cur, [activeCh]: pr.pts.map((p) => ({ ...p })) }, `Curve: ${pr.label}`);
      draw();
    });
    presetRow.appendChild(b);
  }

  let dragIdx = -1;
  let dirty = false;

  const findHitIdx = (px: number, py: number, pts: CurvePoint[]): number => {
    let best = -1;
    let bestDist = GRAB_RADIUS;
    for (let i = 0; i < pts.length; i++) {
      const cp = toCanvas(pts[i]);
      const d = Math.hypot(px - cp.x, py - cp.y);
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    }
    return best;
  };

  cv.addEventListener('pointerdown', (e) => {
    const pt = fromClient(e);
    const cur = getEdits().curves;
    const pts = [...cur[activeCh]].sort((a, b) => a.x - b.x);
    const hit = findHitIdx(pt.px, pt.py, pts);
    if (hit >= 0) {
      dragIdx = hit;
    } else {
      const np = { x: pt.x, y: pt.y };
      pts.push(np);
      pts.sort((a, b) => a.x - b.x);
      dragIdx = pts.indexOf(np);
      dirty = true;
      onCurvesChange({ ...cur, [activeCh]: pts });
      draw();
    }
    cv.setPointerCapture(e.pointerId);
    e.preventDefault();
  });

  cv.addEventListener('pointermove', (e) => {
    if (dragIdx < 0) return;
    const pt = fromClient(e);
    const cur = getEdits().curves;
    const pts = [...cur[activeCh]].sort((a, b) => a.x - b.x);
    if (!pts[dragIdx]) return;

    // Drag interior point well outside the plot to delete it cleanly.
    if (dragIdx > 0 && dragIdx < pts.length - 1 && pt.outDist > DELETE_MARGIN) {
      pts.splice(dragIdx, 1);
      dragIdx = -1;
      dirty = true;
      onCurvesChange({ ...cur, [activeCh]: pts }, 'Removed curve point');
      draw();
      return;
    }

    const np = { x: pt.x, y: pt.y };
    if (dragIdx === 0) np.x = 0;
    else if (dragIdx === pts.length - 1) np.x = 1;
    else np.x = clamp(np.x, pts[dragIdx - 1].x + 0.03, pts[dragIdx + 1].x - 0.03);
    pts[dragIdx] = np;
    dirty = true;
    onCurvesChange({ ...cur, [activeCh]: pts });
    draw();
  });

  const endDrag = () => {
    if (dragIdx < 0 && !dirty) return;
    dragIdx = -1;
    if (dirty) {
      dirty = false;
      onCurvesChange(getEdits().curves, `Curves (${activeCh.toUpperCase()})`);
    }
  };
  cv.addEventListener('pointerup', endDrag);
  cv.addEventListener('pointercancel', endDrag);

  cv.addEventListener('dblclick', (e) => {
    const pt = fromClient(e as unknown as PointerEvent);
    const cur = getEdits().curves;
    const pts = [...cur[activeCh]].sort((a, b) => a.x - b.x);
    const idx = findHitIdx(pt.px, pt.py, pts);
    if (idx > 0 && idx < pts.length - 1) {
      pts.splice(idx, 1);
      onCurvesChange({ ...cur, [activeCh]: pts }, 'Removed curve point');
      draw();
    }
  });

  resetBtn.addEventListener('click', () => {
    const cur = getEdits().curves;
    if (isCurveModified(cur[activeCh])) {
      onCurvesChange({ ...cur, [activeCh]: [{ x: 0, y: 0 }, { x: 1, y: 1 }] }, `Reset ${activeCh.toUpperCase()} curve`);
    } else {
      onCurvesChange(createDefaultCurves(), 'Reset curves');
    }
    draw();
  });

  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => draw()) : null;
  ro?.observe(canvasWrap);

  el.append(topRow, canvasWrap, zonesRow);
  requestAnimationFrame(() => draw());
  draw();

  return {
    el,
    redraw: draw,
    dispose() {
      ro?.disconnect();
    },
  };
}
