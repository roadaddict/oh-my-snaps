import type { HistogramData } from '../engine/types.ts';

export interface HistogramClippingFlags {
  shadowClip: boolean;
  highlightClip: boolean;
  shadowColor: string;
  highlightColor: string;
}

export interface DrawHistogramOptions {
  cssW?: number;
  cssH?: number;
  showGuides?: boolean;
  showClipping?: boolean;
}

export interface HistogramViewHandle {
  el: HTMLElement;
  setHistogram: (hist: HistogramData | null) => void;
  dispose: () => void;
}

const CLIP_THRESHOLD = 0.008;

function clipColorForChannels(r: boolean, g: boolean, b: boolean): string {
  if (r && g && b) return '#F7F5F0';
  if (r && g) return '#F0C65A';
  if (g && b) return '#5ACCE8';
  if (r && b) return '#D67CE0';
  if (r) return '#F0645E';
  if (g) return '#58CE78';
  if (b) return '#6AA4FF';
  return '';
}

export function computeClippingFlags(hist: HistogramData): HistogramClippingFlags {
  let total = 0;
  for (let i = 0; i < 64; i++) total += hist.l[i];
  total = Math.max(1, total);

  const sR = hist.r[0] / total > CLIP_THRESHOLD;
  const sG = hist.g[0] / total > CLIP_THRESHOLD;
  const sB = hist.b[0] / total > CLIP_THRESHOLD;
  const hR = hist.r[63] / total > CLIP_THRESHOLD;
  const hG = hist.g[63] / total > CLIP_THRESHOLD;
  const hB = hist.b[63] / total > CLIP_THRESHOLD;

  const shadowColor = clipColorForChannels(sR, sG, sB);
  const highlightColor = clipColorForChannels(hR, hG, hB);
  return {
    shadowClip: Boolean(shadowColor),
    highlightClip: Boolean(highlightColor),
    shadowColor,
    highlightColor,
  };
}

function smoothInterior(arr: Uint32Array): Float32Array {
  const out = new Float32Array(64);
  out[0] = arr[0];
  out[63] = arr[63];
  for (let i = 1; i < 63; i++) {
    out[i] = 0.25 * arr[i - 1] + 0.5 * arr[i] + 0.25 * arr[i + 1];
  }
  return out;
}

export function drawRgbHistogram(
  canvas: HTMLCanvasElement,
  hist: HistogramData | null,
  opts: DrawHistogramOptions = {},
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const rect = canvas.getBoundingClientRect();
  const w = Math.max(1, Math.round(opts.cssW ?? (rect.width || canvas.width || 348)));
  const h = Math.max(1, Math.round(opts.cssH ?? (rect.height || canvas.height || 60)));
  const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;
  const pw = Math.max(1, Math.round(w * dpr));
  const ph = Math.max(1, Math.round(h * dpr));
  if (canvas.width !== pw || canvas.height !== ph) {
    canvas.width = pw;
    canvas.height = ph;
  }

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  if (opts.showGuides !== false) {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
    ctx.lineWidth = 1;
    for (const frac of [0.2, 0.4, 0.6, 0.8]) {
      const gx = Math.round(w * frac) + 0.5;
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, h);
      ctx.stroke();
    }
  }

  if (!hist) return;

  const maxV = Math.max(1, hist.max);
  const usableH = Math.max(1, h - 6);

  const drawChannelFill = (arr: Float32Array, color: string) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let i = 0; i < 64; i++) {
      const x = (i / 63) * w;
      const y = h - Math.min(1, arr[i] / maxV) * usableH;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fill();
  };

  ctx.globalCompositeOperation = 'screen';
  drawChannelFill(smoothInterior(hist.r), 'rgba(235, 82, 78, 0.58)');
  drawChannelFill(smoothInterior(hist.g), 'rgba(78, 204, 112, 0.58)');
  drawChannelFill(smoothInterior(hist.b), 'rgba(86, 156, 250, 0.58)');
  ctx.globalCompositeOperation = 'source-over';

  const luma = smoothInterior(hist.l);
  drawChannelFill(luma, 'rgba(244, 244, 248, 0.14)');
  ctx.strokeStyle = 'rgba(244, 244, 248, 0.42)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 0; i < 64; i++) {
    const x = (i / 63) * w;
    const y = h - Math.min(1, luma[i] / maxV) * usableH;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  if (opts.showClipping !== false) {
    const clip = computeClippingFlags(hist);
    const drawDot = (cx: number, cy: number, color: string) => {
      ctx.beginPath();
      ctx.arc(cx, cy, 2.25, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
    };
    drawDot(7, 7, clip.shadowClip ? clip.shadowColor : 'rgba(255, 255, 255, 0.16)');
    drawDot(w - 7, 7, clip.highlightClip ? clip.highlightColor : 'rgba(255, 255, 255, 0.16)');
  }
}

export function createHistogramView(): HistogramViewHandle {
  const el = document.createElement('div');
  el.className = 'oms-fix-hist';
  el.setAttribute('role', 'img');
  el.setAttribute('aria-label', 'Live RGB histogram');

  const canvas = document.createElement('canvas');
  canvas.className = 'oms-fix-hist-canvas';
  el.appendChild(canvas);

  let cssW = 348;
  let cssH = 60;
  let latestHist: HistogramData | null = null;

  const paint = () => {
    const r = el.getBoundingClientRect();
    if (r.width > 16) cssW = Math.round(r.width);
    if (r.height > 16) cssH = Math.round(r.height);
    drawRgbHistogram(canvas, latestHist, { cssW, cssH, showGuides: true, showClipping: true });
  };

  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => paint()) : null;
  ro?.observe(el);
  paint();

  return {
    el,
    setHistogram(hist: HistogramData | null) {
      latestHist = hist;
      paint();
    },
    dispose() {
      ro?.disconnect();
    },
  };
}
