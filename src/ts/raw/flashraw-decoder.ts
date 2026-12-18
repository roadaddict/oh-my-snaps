import type { FlashRawDecodePayload, FlashRawWorkerReply, FlashRawWorkerRequest } from '../workers/flashraw.worker.ts';

export interface FlashRawDecodeOptions {
  half?: boolean;
  useEmbeddedDcp?: boolean;
  colorSpace?: 'srgb' | 'display-p3' | 'adobe-rgb' | 'prophoto' | 'rec2020';
  timeoutMs?: number;
}

export type FlashRawDecodeResult = FlashRawDecodePayload;

const DEFAULT_TIMEOUT_MS = 120_000;

let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<
  number,
  {
    resolve: (value: FlashRawWorkerReply) => void;
    reject: (reason?: unknown) => void;
    timer: ReturnType<typeof setTimeout>;
  }
>();

function rejectAll(err: Error): void {
  for (const [id, entry] of pending.entries()) {
    clearTimeout(entry.timer);
    pending.delete(id);
    entry.reject(err);
  }
}

function getWorker(): Worker | null {
  if (typeof Worker === 'undefined') return null;
  if (worker) return worker;
  try {
    const w = new Worker(new URL('../workers/flashraw.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (ev: MessageEvent<FlashRawWorkerReply>) => {
      const entry = pending.get(ev.data.id);
      if (!entry) return;
      clearTimeout(entry.timer);
      pending.delete(ev.data.id);
      entry.resolve(ev.data);
    };
    w.onerror = (ev) => {
      const msg = ev?.message || 'FlashRaw worker error';
      try {
        w.terminate();
      } catch {
        // Ignore terminate error.
      }
      worker = null;
      rejectAll(new Error(msg));
    };
    worker = w;
    return w;
  } catch {
    return null;
  }
}

async function copyToTransferableBytes(input: Blob | Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
  if (input instanceof Blob) {
    return new Uint8Array(await input.arrayBuffer());
  }
  return new Uint8Array(input);
}

function runWorkerRequest(req: FlashRawWorkerRequest, transfer: Transferable[], timeoutMs: number): Promise<FlashRawWorkerReply> {
  const w = getWorker();
  if (!w) {
    return Promise.reject(new Error('Worker unavailable'));
  }
  return new Promise<FlashRawWorkerReply>((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(req.id);
      try {
        w.terminate();
      } catch {
        // Ignore terminate error.
      }
      if (worker === w) worker = null;
      reject(new Error(`FlashRaw timed out after ${Math.round(timeoutMs / 1000)}s`));
    }, timeoutMs);
    pending.set(req.id, { resolve, reject, timer });
    try {
      w.postMessage(req, transfer);
    } catch (err) {
      clearTimeout(timer);
      pending.delete(req.id);
      reject(err);
    }
  });
}

async function decodeDirectFallback(
  bytes: Uint8Array<ArrayBuffer>,
  opts: FlashRawDecodeOptions,
): Promise<FlashRawDecodeResult> {
  const { FlashRaw } = await import('flashraw');
  const t0 = performance.now();
  const raw = await FlashRaw.open(bytes);
  try {
    const meta = raw.metadata;
    const colorSpace = opts.colorSpace ?? 'srgb';
    const demosaic = opts.half ? ('half-size' as const) : ('auto' as const);
    let usedEmbeddedDcp = Boolean(opts.useEmbeddedDcp && meta?.dng?.profile);
    let frame;
    try {
      frame = await raw.decode({
        output: 'rgba8',
        demosaic,
        colorSpace,
        ...(usedEmbeddedDcp ? { cameraProfile: 'embedded' as const } : {}),
      });
    } catch (err) {
      if (!usedEmbeddedDcp) throw err;
      usedEmbeddedDcp = false;
      frame = await raw.decode({
        output: 'rgba8',
        demosaic,
        colorSpace,
      });
    }
    const rgba =
      frame.data.byteOffset === 0 && frame.data.byteLength === frame.data.buffer.byteLength
        ? frame.data
        : new Uint8ClampedArray(frame.data);
    return {
      width: frame.width,
      height: frame.height,
      rgba,
      orientation: frame.orientation,
      make: meta.camera?.make || '',
      model: meta.camera?.model || '',
      iso: meta.exposure?.iso ?? null,
      backend:
        frame.backend.decode +
        (frame.backend.fallbackReason ? ` — ${frame.backend.fallbackReason}` : ''),
      binary: frame.backend.binary,
      usedEmbeddedDcp,
      ms: Math.round(performance.now() - t0),
    };
  } finally {
    raw.close();
  }
}

export async function decodeRawWithFlashRaw(
  input: Blob | Uint8Array,
  opts: FlashRawDecodeOptions = {},
): Promise<FlashRawDecodeResult> {
  const bytes = await copyToTransferableBytes(input);
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  if (typeof Worker !== 'undefined') {
    const reply = await runWorkerRequest(
      {
        id: nextId++,
        action: 'decode',
        bytes: bytes.buffer,
        half: opts.half,
        useEmbeddedDcp: opts.useEmbeddedDcp,
        colorSpace: opts.colorSpace,
      },
      [bytes.buffer],
      timeoutMs,
    );
    if (!reply.ok) {
      throw new Error(reply.error);
    }
    if (reply.action !== 'decode') {
      throw new Error('Unexpected FlashRaw worker response');
    }
    return reply.result;
  }
  return decodeDirectFallback(bytes, opts);
}

export async function extractRawPreviewWithFlashRaw(input: Blob | Uint8Array): Promise<Blob | null> {
  const bytes = await copyToTransferableBytes(input);
  if (typeof Worker !== 'undefined') {
    try {
      const reply = await runWorkerRequest(
        {
          id: nextId++,
          action: 'preview',
          bytes: bytes.buffer,
        },
        [bytes.buffer],
        30_000,
      );
      if (reply.ok && reply.action === 'preview' && reply.preview) {
        return new Blob([reply.preview.data], { type: reply.preview.mimeType });
      }
      return null;
    } catch {
      return null;
    }
  }
  try {
    const { FlashRaw } = await import('flashraw');
    const raw = await FlashRaw.open(bytes);
    try {
      const prev = await raw.preview();
      if (!prev || !prev.data?.byteLength) return null;
      return new Blob([prev.data], { type: prev.mimeType || 'image/jpeg' });
    } finally {
      raw.close();
    }
  } catch {
    return null;
  }
}
