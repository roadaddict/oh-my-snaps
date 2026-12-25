import { curveEval } from '../../engine/fxr-webgl.js';
import { clamp, createDefaultCurves, isAnyCurveModified } from '../../engine/edit-math.ts';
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

export function createCurvesPanel(
  getEdits: () => EditState,
  onCurvesChange: (next: ToneCurves) => void,
  onCancel: () => void,
  onDone: () => void,
): HTMLElement {
  const el = document.createElement('div');
  el.className = 'oms-subsheet oms-curves-panel';

  let activeCh: CurveChannelId = 'rgb';

  const topRow = document.createElement('div');
  topRow.className = 'oms-curves-top oms-fade-on-scrub';

  const chTabs = document.createElement('div');
  chTabs.className = 'oms-inline-tabs';
  const presetRow = document.createElement('div');
  presetRow.className = 'oms-inline-presets';

  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('viewBox', '0 0 240 128');
  svg.setAttribute('class', 'oms-curves-svg');

  const zonesRow = document.createElement('div');
  zonesRow.className = 'oms-curves-zones';
  zonesRow.innerHTML = '<span>BLACKS</span><span>SHADOWS</span><span>MIDS</span><span>HIGHS</span><span>WHITES</span>';

  const footer = document.createElement('div');
  footer.className = 'oms-sub-footer oms-fade-on-scrub';
  footer.innerHTML = `
    <button type="button" class="oms-foot-cancel" data-cancel>${ICONS.x} Cancel</button>
    <span class="oms-foot-center">
      <span class="oms-foot-title">CURVES</span>
      <button type="button" class="oms-foot-reset" data-reset aria-label="Reset curves" hidden>${ICONS.reset}</button>
    </span>
    <button type="button" class="oms-foot-done" data-done>${ICONS.check} Done</button>`;

  const resetBtn = footer.querySelector<HTMLButtonElement>('[data-reset]')!;

  const draw = () => {
    const curves = getEdits().curves;
    const pts = [...curves[activeCh]].sort((a, b) => a.x - b.x);
    const evalFn = curveEval(pts.map((p) => [p.x, p.y]));
    const color = CHANNELS.find((c) => c.id === activeCh)!.color;

    let d = '';
    for (let i = 0; i <= 48; i++) {
      const x = i / 48;
      const y = clamp(evalFn(x), 0, 1);
      d += `${i === 0 ? 'M' : 'L'}${(x * 240).toFixed(1)} ${((1 - y) * 128).toFixed(1)}`;
    }

    const grid = [0.25, 0.5, 0.75]
      .map(
        (f) => `<line x1="${f * 240}" y1="0" x2="${f * 240}" y2="128" stroke="rgba(255,255,255,0.06)" />
                <line x1="0" y1="${f * 128}" x2="240" y2="${f * 128}" stroke="rgba(255,255,255,0.06)" />`,
      )
      .join('');

    const handles = pts
      .map(
        (p, idx) =>
          `<circle cx="${p.x * 240}" cy="${(1 - p.y) * 128}" r="5.5" fill="#09090D" stroke="${color}" stroke-width="2" data-pt="${idx}" style="cursor:grab" />`,
      )
      .join('');

    svg.innerHTML = `${grid}
      <line x1="0" y1="128" x2="240" y2="0" stroke="rgba(255,255,255,0.12)" stroke-dasharray="3 3" />
      <path d="${d}" fill="none" stroke="${color}" stroke-width="2.2" stroke-linecap="round" />
      ${handles}`;
    resetBtn.hidden = !isAnyCurveModified(curves);
  };

  for (const ch of CHANNELS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `oms-cat-tab${ch.id === activeCh ? ' is-active' : ''}`;
    b.innerHTML = `<span>${ch.label}</span><span class="oms-tab-dot"></span>`;
    b.addEventListener('click', () => {
      activeCh = ch.id;
      chTabs.querySelectorAll('.oms-cat-tab').forEach((n) => n.classList.toggle('is-active', n === b));
      draw();
    });
    chTabs.appendChild(b);
  }

  for (const pr of PRESETS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'oms-preset-chip';
    b.textContent = pr.label;
    b.addEventListener('click', () => {
      const cur = getEdits().curves;
      onCurvesChange({ ...cur, [activeCh]: pr.pts.map((p) => ({ ...p })) });
      draw();
    });
    presetRow.appendChild(b);
  }

  topRow.append(chTabs, presetRow);

  let dragIdx = -1;
  const ptFromEvent = (e: PointerEvent) => {
    const r = svg.getBoundingClientRect();
    return {
      x: clamp((e.clientX - r.left) / r.width, 0, 1),
      y: clamp(1 - (e.clientY - r.top) / r.height, 0, 1),
    };
  };

  svg.addEventListener('pointerdown', (e) => {
    const target = e.target as Element;
    const hit = target.getAttribute('data-pt');
    const cur = getEdits().curves;
    const pts = [...cur[activeCh]].sort((a, b) => a.x - b.x);
    if (hit !== null) {
      dragIdx = Number(hit);
    } else {
      const np = ptFromEvent(e);
      pts.push(np);
      pts.sort((a, b) => a.x - b.x);
      dragIdx = pts.indexOf(np);
      onCurvesChange({ ...cur, [activeCh]: pts });
      draw();
    }
    svg.setPointerCapture(e.pointerId);
    e.preventDefault();
  });

  svg.addEventListener('pointermove', (e) => {
    if (dragIdx < 0) return;
    const cur = getEdits().curves;
    const pts = [...cur[activeCh]].sort((a, b) => a.x - b.x);
    if (!pts[dragIdx]) return;
    const np = ptFromEvent(e);
    if (dragIdx === 0) np.x = 0;
    else if (dragIdx === pts.length - 1) np.x = 1;
    else np.x = clamp(np.x, pts[dragIdx - 1].x + 0.03, pts[dragIdx + 1].x - 0.03);
    pts[dragIdx] = np;
    onCurvesChange({ ...cur, [activeCh]: pts });
    draw();
  });

  svg.addEventListener('pointerup', () => (dragIdx = -1));
  svg.addEventListener('pointercancel', () => (dragIdx = -1));

  svg.addEventListener('dblclick', (e) => {
    const hit = (e.target as Element).getAttribute('data-pt');
    if (hit === null) return;
    const idx = Number(hit);
    const cur = getEdits().curves;
    const pts = [...cur[activeCh]].sort((a, b) => a.x - b.x);
    if (idx > 0 && idx < pts.length - 1) {
      pts.splice(idx, 1);
      onCurvesChange({ ...cur, [activeCh]: pts });
      draw();
    }
  });

  footer.querySelector('[data-cancel]')?.addEventListener('click', onCancel);
  footer.querySelector('[data-done]')?.addEventListener('click', onDone);
  resetBtn.addEventListener('click', () => {
    onCurvesChange(createDefaultCurves());
    draw();
  });

  el.append(topRow, svg, zonesRow, footer);
  draw();
  return el;
}
