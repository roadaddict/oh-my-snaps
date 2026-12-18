interface ThumbReply {
  id: number;
  blob: Blob | null;
}

const THUMB_TIMEOUT_MS = 15_000;

let worker: Worker | null = null;
let workerFailed = false;
let nextId = 1;
const pending = new Map<
  number,
  { resolve: (blob: Blob | null) => void; timer: ReturnType<typeof setTimeout> }
>();

function settleAllNull(): void {
  for (const [id, p] of pending.entries()) {
    clearTimeout(p.timer);
    pending.delete(id);
    p.resolve(null);
  }
}

function getWorker(): Worker | null {
  if (workerFailed) return null;
  if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') return null;
  if (worker) return worker;
  try {
    const w = new Worker(new URL('./workers/thumb.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (ev: MessageEvent<ThumbReply>) => {
      const p = pending.get(ev.data.id);
      if (!p) return;
      clearTimeout(p.timer);
      pending.delete(ev.data.id);
      p.resolve(ev.data.blob ?? null);
    };
    w.onerror = () => {
      workerFailed = true;
      try {
        w.terminate();
      } catch {
        // Ignore termination failure.
      }
      worker = null;
      settleAllNull();
    };
    worker = w;
    return w;
  } catch {
    workerFailed = true;
    return null;
  }
}

export async function generateThumbInWorker(blob: Blob, maxDim = 360, quality = 0.8): Promise<Blob | null> {
  const w = getWorker();
  if (!w || !blob) return null;
  const id = nextId++;
  return new Promise<Blob | null>((resolve) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      resolve(null);
    }, THUMB_TIMEOUT_MS);
    pending.set(id, { resolve, timer });
    try {
      w.postMessage({ id, blob, maxDim, quality });
    } catch {
      clearTimeout(timer);
      pending.delete(id);
      resolve(null);
    }
  });
}
