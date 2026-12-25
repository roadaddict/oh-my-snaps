import {
  clamp,
  computeHueHistogram60,
  computeRgbHistogram,
  constrainCropRect,
  getAspectRatioValue,
  getOrientedDimensions,
  hslToHex,
  rgbToHsl,
} from '../engine/edit-math.ts';
import type { GpuEditEngine } from '../engine/gpu-pipeline.ts';
import type { CropRect, EditState, FilmLook, HealSpot, HistogramData, MaskLayer } from '../engine/types.ts';

export interface PhotoCanvasCallbacks {
  getEdits: () => EditState;
  getUserLooks: () => FilmLook[];
  onCropRectChange: (rect: CropRect) => void;
  onUpdateMask: (id: string, patch: Partial<MaskLayer>, commit?: boolean) => void;
  onAddHealSpot: (spot: HealSpot) => void;
  onPickColor: (sample: { hue: number; sat: number; lum: number; hex: string }) => void;
}

export interface PhotoCanvasState {
  isCropMode: boolean;
  showOriginal: boolean;
  splitCompare: boolean;
  showHistogram: boolean;
  isMaskMode: boolean;
  selectedMaskId: string | null;
  showMaskOverlay: boolean;
  isRetouchMode: boolean;
  isPickingColor: boolean;
  healSize: number;
  healFeather: number;
  coarseHsl: boolean;
}

export interface PhotoCanvasHandle {
  el: HTMLElement;
  setSource: (source: HTMLCanvasElement | ImageBitmap) => void;
  render: (state: PhotoCanvasState) => Promise<void>;
  getHueHistogram: () => number[];
  getOutputDimensions: () => { width: number; height: number };
  getEditedCanvas: () => HTMLCanvasElement;
  dispose: () => void;
}

type DragHandle = 'move' | 'nw' | 'ne' | 'sw' | 'se' | 'n' | 's' | 'e' | 'w';

export function createPhotoCanvas(
  engine: GpuEditEngine,
  cb: PhotoCanvasCallbacks,
): PhotoCanvasHandle {
  const el = document.createElement('div');
  el.className = 'oms-stage';

  const frame = document.createElement('div');
  frame.className = 'oms-stage-frame';

  const editedCanvas = document.createElement('canvas');
  editedCanvas.className = 'oms-stage-canvas';
  editedCanvas.setAttribute('aria-label', 'Edited photo preview');

  const origCanvas = document.createElement('canvas');
  origCanvas.className = 'oms-stage-orig';
  origCanvas.hidden = true;

  const splitLine = document.createElement('div');
  splitLine.className = 'oms-split-line';
  splitLine.hidden = true;
  splitLine.innerHTML = '<span class="oms-split-handle" aria-hidden="true">‹ ›</span>';

  const histWrap = document.createElement('canvas');
  histWrap.className = 'oms-hist-overlay oms-fade-on-scrub';
  histWrap.width = 160;
  histWrap.height = 56;
  histWrap.hidden = true;

  const overlay = document.createElement('div');
  overlay.className = 'oms-stage-overlay';

  const origPill = document.createElement('span');
  origPill.className = 'oms-orig-pill';
  origPill.textContent = 'ORIGINAL';
  origPill.hidden = true;

  frame.append(editedCanvas, origCanvas, splitLine, overlay, origPill);
  el.append(frame, histWrap);

  let source: HTMLCanvasElement | ImageBitmap | null = null;
  let lastState: PhotoCanvasState = {
    isCropMode: false,
    showOriginal: false,
    splitCompare: false,
    showHistogram: false,
    isMaskMode: false,
    selectedMaskId: null,
    showMaskOverlay: false,
    isRetouchMode: false,
    isPickingColor: false,
    healSize: 32,
    healFeather: 55,
    coarseHsl: false,
  };
  let outDims = { width: 0, height: 0 };
  let splitPos = 0.5;
  let cachedHueHist: number[] = [];
  let cachedSourceSig = '';
  let renderSeq = 0;

  const drawHistogram = (hist: HistogramData) => {
    const ctx = histWrap.getContext('2d');
    if (!ctx) return;
    const w = histWrap.width;
    const h = histWrap.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(8, 8, 12, 0.72)';
    ctx.fillRect(0, 0, w, h);

    const drawCh = (arr: Uint32Array, color: string) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let i = 0; i < 64; i++) {
        const x = (i / 63) * w;
        const y = h - Math.min(1, arr[i] / hist.max) * (h - 6);
        ctx.lineTo(x, y);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();
    };
    ctx.globalCompositeOperation = 'screen';
    drawCh(hist.r, 'rgba(235, 85, 80, 0.65)');
    drawCh(hist.g, 'rgba(85, 210, 115, 0.65)');
    drawCh(hist.b, 'rgba(95, 160, 250, 0.65)');
    ctx.globalCompositeOperation = 'source-over';
  };

  const samplePixelsFrom = (src: HTMLCanvasElement | ImageBitmap, max = 128): Uint8ClampedArray | null => {
    const scale = Math.min(1, max / Math.max(src.width, src.height));
    const w = Math.max(1, Math.round(src.width * scale));
    const h = Math.max(1, Math.round(src.height * scale));
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(src, 0, 0, w, h);
    return ctx.getImageData(0, 0, w, h).data;
  };

  const updateOriginalCanvas = () => {
    if (!source) return;
    const edits = cb.getEdits();
    const { rotation, flipX, flipY, rect } = edits.crop;
    const rot90 = rotation === 90 || rotation === 270;
    const ow = rot90 ? source.height : source.width;
    const oh = rot90 ? source.width : source.height;
    const useCrop = !lastState.isCropMode;
    const cx = useCrop ? Math.round(rect.x * ow) : 0;
    const cy = useCrop ? Math.round(rect.y * oh) : 0;
    const cw = useCrop ? Math.max(1, Math.round(rect.width * ow)) : ow;
    const ch = useCrop ? Math.max(1, Math.round(rect.height * oh)) : oh;

    const orient = document.createElement('canvas');
    orient.width = ow;
    orient.height = oh;
    const octx = orient.getContext('2d');
    if (octx) {
      octx.translate(ow / 2, oh / 2);
      octx.rotate((rotation * Math.PI) / 180);
      octx.scale(flipX ? -1 : 1, flipY ? -1 : 1);
      octx.drawImage(source, -source.width / 2, -source.height / 2);
    }
    origCanvas.width = cw;
    origCanvas.height = ch;
    origCanvas.getContext('2d')?.drawImage(orient, cx, cy, cw, ch, 0, 0, cw, ch);
  };

  const syncSplitVisual = () => {
    const showSplit = lastState.splitCompare && !lastState.isCropMode && !lastState.showOriginal;
    origCanvas.hidden = !showSplit;
    splitLine.hidden = !showSplit;
    if (showSplit) {
      const pct = splitPos * 100;
      origCanvas.style.clipPath = `inset(0 ${100 - pct}% 0 0)`;
      splitLine.style.left = `${pct}%`;
    }
  };

  const renderOverlays = () => {
    overlay.innerHTML = '';
    const edits = cb.getEdits();
    overlay.classList.toggle('is-interactive', lastState.isCropMode || lastState.isMaskMode || lastState.isRetouchMode || lastState.isPickingColor);
    overlay.classList.toggle('is-crosshair', lastState.isPickingColor || lastState.isRetouchMode);

    if (lastState.isCropMode && source) {
      const { width: ow, height: oh } = getOrientedDimensions(source.width, source.height, edits.crop.rotation);
      const r = edits.crop.rect;
      const box = document.createElement('div');
      box.className = 'oms-crop-box';
      box.style.left = `${r.x * 100}%`;
      box.style.top = `${r.y * 100}%`;
      box.style.width = `${r.width * 100}%`;
      box.style.height = `${r.height * 100}%`;

      if (edits.crop.grid === 'thirds' || edits.crop.grid === 'golden') {
        const p = edits.crop.grid === 'golden' ? [38.2, 61.8] : [33.33, 66.67];
        box.innerHTML += `<span class="oms-grid-v" style="left:${p[0]}%"></span><span class="oms-grid-v" style="left:${p[1]}%"></span><span class="oms-grid-h" style="top:${p[0]}%"></span><span class="oms-grid-h" style="top:${p[1]}%"></span>`;
      } else if (edits.crop.grid === 'center') {
        box.innerHTML += `<span class="oms-grid-v" style="left:50%"></span><span class="oms-grid-h" style="top:50%"></span>`;
      }

      const handles: DragHandle[] = ['nw', 'ne', 'sw', 'se', 'n', 's', 'e', 'w'];
      for (const h of handles) {
        const hd = document.createElement('span');
        hd.className = `oms-crop-h is-${h}`;
        hd.dataset.handle = h;
        box.appendChild(hd);
      }
      box.dataset.handle = 'move';
      overlay.appendChild(box);

      let activeHandle: DragHandle | null = null;
      let startX = 0;
      let startY = 0;
      let startRect: CropRect = { ...r };

      const onDown = (e: PointerEvent) => {
        const target = e.target as HTMLElement;
        activeHandle = (target.dataset.handle as DragHandle) || 'move';
        startX = e.clientX;
        startY = e.clientY;
        startRect = { ...cb.getEdits().crop.rect };
        box.setPointerCapture(e.pointerId);
        e.stopPropagation();
        e.preventDefault();
      };
      const onMove = (e: PointerEvent) => {
        if (!activeHandle) return;
        const fr = overlay.getBoundingClientRect();
        if (fr.width <= 0 || fr.height <= 0) return;
        const dx = (e.clientX - startX) / fr.width;
        const dy = (e.clientY - startY) / fr.height;
        let next: CropRect = { ...startRect };
        if (activeHandle === 'move') {
          next.x = clamp(startRect.x + dx, 0, 1 - startRect.width);
          next.y = clamp(startRect.y + dy, 0, 1 - startRect.height);
        } else {
          if (activeHandle.includes('w')) {
            const nx = clamp(startRect.x + dx, 0, startRect.x + startRect.width - 0.1);
            next.width = startRect.x + startRect.width - nx;
            next.x = nx;
          }
          if (activeHandle.includes('e')) {
            next.width = clamp(startRect.width + dx, 0.1, 1 - startRect.x);
          }
          if (activeHandle.includes('n')) {
            const ny = clamp(startRect.y + dy, 0, startRect.y + startRect.height - 0.1);
            next.height = startRect.y + startRect.height - ny;
            next.y = ny;
          }
          if (activeHandle.includes('s')) {
            next.height = clamp(startRect.height + dy, 0.1, 1 - startRect.y);
          }
          const c = cb.getEdits().crop;
          const ar = getAspectRatioValue(c.aspectRatio, c.orientation, ow, oh);
          if (ar) next = constrainCropRect(next, ar, ow, oh);
        }
        cb.onCropRectChange(next);
      };
      const onUp = () => {
        activeHandle = null;
      };
      box.addEventListener('pointerdown', onDown);
      box.addEventListener('pointermove', onMove);
      box.addEventListener('pointerup', onUp);
      box.addEventListener('pointercancel', onUp);
    }

    if (lastState.isMaskMode && lastState.selectedMaskId) {
      const m = edits.masks.find((x) => x.id === lastState.selectedMaskId);
      if (m && (m.type === 'radial' || m.type === 'linear')) {
        const pin = document.createElement('div');
        pin.className = `oms-mask-pin${m.type === 'radial' ? ' is-radial' : ' is-linear'}`;
        pin.style.left = `${m.x * 100}%`;
        pin.style.top = `${m.y * 100}%`;
        if (m.type === 'radial') {
          pin.style.width = `${m.radiusX * 200}%`;
          pin.style.height = `${m.radiusY * 200}%`;
        } else {
          pin.style.transform = `translate(-50%, -50%) rotate(${m.angle}deg)`;
        }
        pin.innerHTML = '<span class="oms-mask-dot"></span>';
        overlay.appendChild(pin);

        let draggingMask = false;
        pin.addEventListener('pointerdown', (e) => {
          draggingMask = true;
          pin.setPointerCapture(e.pointerId);
          e.stopPropagation();
        });
        pin.addEventListener('pointermove', (e) => {
          if (!draggingMask) return;
          const fr = overlay.getBoundingClientRect();
          if (fr.width <= 0 || fr.height <= 0) return;
          const nx = clamp((e.clientX - fr.left) / fr.width, 0.02, 0.98);
          const ny = clamp((e.clientY - fr.top) / fr.height, 0.02, 0.98);
          pin.style.left = `${nx * 100}%`;
          pin.style.top = `${ny * 100}%`;
          cb.onUpdateMask(m.id, { x: nx, y: ny }, false);
        });
        const endMask = () => {
          if (!draggingMask) return;
          draggingMask = false;
          const nx = parseFloat(pin.style.left) / 100;
          const ny = parseFloat(pin.style.top) / 100;
          cb.onUpdateMask(m.id, { x: nx, y: ny }, true);
        };
        pin.addEventListener('pointerup', endMask);
        pin.addEventListener('pointercancel', endMask);
      }
    }

    if (lastState.isRetouchMode) {
      for (const sp of edits.healSpots) {
        const ring = document.createElement('span');
        ring.className = 'oms-heal-ring';
        ring.style.left = `${sp.x * 100}%`;
        ring.style.top = `${sp.y * 100}%`;
        const pct = sp.radius * 200;
        ring.style.width = `${pct}%`;
        ring.style.paddingTop = `${pct}%`;
        overlay.appendChild(ring);
      }
    }
  };

  // Overlay pointer handlers for Brush painting, Spot Heal taps, and HSL Eyedropper
  let paintingBrush = false;
  overlay.addEventListener('pointerdown', (e) => {
    const fr = overlay.getBoundingClientRect();
    if (fr.width <= 0 || fr.height <= 0) return;
    const nx = clamp((e.clientX - fr.left) / fr.width, 0, 1);
    const ny = clamp((e.clientY - fr.top) / fr.height, 0, 1);

    if (lastState.isPickingColor && source) {
      const tmp = document.createElement('canvas');
      tmp.width = 1;
      tmp.height = 1;
      const ctx = tmp.getContext('2d');
      if (ctx) {
        ctx.drawImage(
          editedCanvas,
          clamp(Math.floor(nx * editedCanvas.width), 0, Math.max(0, editedCanvas.width - 1)),
          clamp(Math.floor(ny * editedCanvas.height), 0, Math.max(0, editedCanvas.height - 1)),
          1,
          1,
          0,
          0,
          1,
          1,
        );
        const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
        const [h, s, l] = rgbToHsl(r, g, b);
        cb.onPickColor({ hue: Math.round(h), sat: s, lum: l, hex: hslToHex(h, s, l) });
      }
      return;
    }

    if (lastState.isRetouchMode) {
      const radius = clamp(lastState.healSize / 800, 0.012, 0.08);
      const srcOffset = Math.min(0.12, radius * 2.4);
      const srcX = nx + srcOffset < 0.96 ? nx + srcOffset : nx - srcOffset;
      const srcY = clamp(ny - radius * 0.5, 0.04, 0.96);
      cb.onAddHealSpot({
        id: `h-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        x: nx,
        y: ny,
        radius,
        srcX,
        srcY,
        feather: lastState.healFeather,
      });
      return;
    }

    if (lastState.isMaskMode && lastState.selectedMaskId) {
      const m = cb.getEdits().masks.find((x) => x.id === lastState.selectedMaskId);
      if (m?.type === 'brush') {
        paintingBrush = true;
        overlay.setPointerCapture(e.pointerId);
        const r = clamp(m.brushSize / 700, 0.02, 0.16);
        const nextStrokes = [...(m.strokes || []), { x: nx, y: ny, r }];
        cb.onUpdateMask(m.id, { strokes: nextStrokes }, false);
      }
    }
  });

  overlay.addEventListener('pointermove', (e) => {
    if (!paintingBrush || !lastState.selectedMaskId) return;
    const m = cb.getEdits().masks.find((x) => x.id === lastState.selectedMaskId);
    if (!m || m.type !== 'brush') return;
    const fr = overlay.getBoundingClientRect();
    if (fr.width <= 0 || fr.height <= 0) return;
    const nx = clamp((e.clientX - fr.left) / fr.width, 0, 1);
    const ny = clamp((e.clientY - fr.top) / fr.height, 0, 1);
    const r = clamp(m.brushSize / 700, 0.02, 0.16);
    const prev = m.strokes || [];
    const last = prev[prev.length - 1];
    if (last && Math.hypot(nx - last.x, ny - last.y) < r * 0.3) return;
    cb.onUpdateMask(m.id, { strokes: [...prev, { x: nx, y: ny, r }] }, false);
  });

  const endBrush = () => {
    if (!paintingBrush || !lastState.selectedMaskId) return;
    paintingBrush = false;
    const m = cb.getEdits().masks.find((x) => x.id === lastState.selectedMaskId);
    if (m) cb.onUpdateMask(m.id, { strokes: m.strokes }, true);
  };
  overlay.addEventListener('pointerup', endBrush);
  overlay.addEventListener('pointercancel', endBrush);

  // Split compare divider drag
  let dragSplit = false;
  splitLine.addEventListener('pointerdown', (e) => {
    dragSplit = true;
    splitLine.setPointerCapture(e.pointerId);
    e.stopPropagation();
    e.preventDefault();
  });
  splitLine.addEventListener('pointermove', (e) => {
    if (!dragSplit) return;
    const r = frame.getBoundingClientRect();
    if (r.width <= 0) return;
    splitPos = clamp((e.clientX - r.left) / r.width, 0.05, 0.95);
    syncSplitVisual();
  });
  splitLine.addEventListener('pointerup', () => (dragSplit = false));
  splitLine.addEventListener('pointercancel', () => (dragSplit = false));

  // Press-and-hold photo to preview Original when not in an interactive overlay mode
  let holdTimer = 0;
  let holdingOrig = false;
  editedCanvas.addEventListener('pointerdown', () => {
    if (lastState.isCropMode || lastState.isMaskMode || lastState.isRetouchMode || lastState.isPickingColor || lastState.splitCompare) return;
    holdTimer = window.setTimeout(() => {
      holdingOrig = true;
      origPill.hidden = false;
      if (source) void engine.render(editedCanvas, source, cb.getEdits(), cb.getUserLooks(), { isCropMode: false, showOriginal: true });
    }, 180);
  });
  const releaseHold = () => {
    clearTimeout(holdTimer);
    if (holdingOrig) {
      holdingOrig = false;
      origPill.hidden = true;
      if (source) void engine.render(editedCanvas, source, cb.getEdits(), cb.getUserLooks(), { isCropMode: lastState.isCropMode, showOriginal: lastState.showOriginal });
    }
  };
  editedCanvas.addEventListener('pointerup', releaseHold);
  editedCanvas.addEventListener('pointercancel', releaseHold);
  editedCanvas.addEventListener('pointerleave', releaseHold);

  const render = async (state: PhotoCanvasState) => {
    lastState = state;
    if (!source) return;
    const seq = ++renderSeq;
    const edits = cb.getEdits();
    const maskIdx = state.selectedMaskId ? edits.masks.findIndex((m) => m.id === state.selectedMaskId) : -1;

    const dims = await engine.render(editedCanvas, source, edits, cb.getUserLooks(), {
      isCropMode: state.isCropMode,
      showOriginal: state.showOriginal,
      coarseHsl: state.coarseHsl,
      previewMaskIndex: maskIdx >= 0 ? maskIdx : -1,
      showMaskOverlay: state.isMaskMode && state.showMaskOverlay && maskIdx >= 0,
    });
    if (seq !== renderSeq) return;
    outDims = dims;

    if (state.splitCompare && !state.isCropMode && !state.showOriginal) {
      updateOriginalCanvas();
    }
    syncSplitVisual();
    renderOverlays();

    histWrap.hidden = !state.showHistogram;
    if (state.showHistogram) {
      const px = samplePixelsFrom(editedCanvas, 96);
      if (px) drawHistogram(computeRgbHistogram(px));
    }

    const srcSig = `${source.width}x${source.height}`;
    if (srcSig !== cachedSourceSig) {
      const px = samplePixelsFrom(source, 96);
      if (px) {
        cachedHueHist = computeHueHistogram60(px);
        cachedSourceSig = srcSig;
      }
    }
  };

  return {
    el,
    setSource(next) {
      source = next;
      cachedSourceSig = '';
      engine.invalidateSource();
      const px = samplePixelsFrom(next, 96);
      if (px) cachedHueHist = computeHueHistogram60(px);
    },
    render,
    getHueHistogram: () => cachedHueHist,
    getOutputDimensions: () => outDims,
    getEditedCanvas: () => editedCanvas,
    dispose() {
      clearTimeout(holdTimer);
      engine.dispose();
    },
  };
}
