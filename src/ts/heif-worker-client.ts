interface HeifWorkerResponse {
  id: number;
  ok: boolean;
  mode?: 'jpeg' | 'rgba';
  buffer?: ArrayBuffer;
  width?: number;
  height?: number;
  error?: string;
}

let worker: Worker | null = null;
let jobSeq = 0;
const pending = new Map<
  number,
  {
    resolve: (res: HeifWorkerResponse) => void;
    reject: (err: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  }
>();

function getWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL('./heif.worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (event: MessageEvent<HeifWorkerResponse>) => {
    const res = event.data;
    const job = pending.get(res.id);
    if (!job) return;
    pending.delete(res.id);
    clearTimeout(job.timer);
    if (res.ok) job.resolve(res);
    else job.reject(new Error(res.error || 'HEIF worker decode failed'));
  };
  worker.onerror = () => {
    for (const [id, job] of pending) {
      clearTimeout(job.timer);
      job.reject(new Error('HEIF worker crashed'));
      pending.delete(id);
    }
    worker?.terminate();
    worker = null;
  };
  return worker;
}

async function encodeRgbaToJpeg(
  rgbaBuffer: ArrayBuffer,
  width: number,
  height: number,
  maxDim: number,
): Promise<Blob> {
  const cv = document.createElement('canvas');
  cv.width = width;
  cv.height = height;
  const ctx = cv.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D unavailable for HEIF encode');
  const imgData = new ImageData(new Uint8ClampedArray(rgbaBuffer), width, height);
  ctx.putImageData(imgData, 0, 0);

  let outCv = cv;
  if (maxDim > 0 && Math.max(width, height) > maxDim) {
    const scale = maxDim / Math.max(width, height);
    const tw = Math.max(1, Math.round(width * scale));
    const th = Math.max(1, Math.round(height * scale));
    outCv = document.createElement('canvas');
    outCv.width = tw;
    outCv.height = th;
    const octx = outCv.getContext('2d');
    if (octx) {
      octx.imageSmoothingQuality = 'high';
      octx.drawImage(cv, 0, 0, tw, th);
    }
  }
  const blob = await new Promise<Blob | null>((res) => outCv.toBlob(res, 'image/jpeg', 0.94));
  if (!blob) throw new Error('Could not encode decoded HEIC frame');
  return blob;
}

export async function decodeHeicInWorker(buf: ArrayBuffer, maxDim = 0): Promise<Blob> {
  if (typeof Worker === 'undefined') {
    throw new Error('Web Workers unavailable');
  }
  const w = getWorker();
  const libUrl = new URL('vendor/heif/libheif-bundle.js', document.baseURI).href;
  const transferBuf = buf.slice(0);

  const res = await new Promise<HeifWorkerResponse>((resolve, reject) => {
    const id = ++jobSeq;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error('HEIF worker timed out'));
    }, 60000);
    pending.set(id, { resolve, reject, timer });
    w.postMessage({ id, libUrl, buffer: transferBuf, maxDim }, [transferBuf]);
  });

  if (res.mode === 'jpeg' && res.buffer) {
    return new Blob([res.buffer], { type: 'image/jpeg' });
  }
  if (res.mode === 'rgba' && res.buffer && res.width && res.height) {
    return encodeRgbaToJpeg(res.buffer, res.width, res.height, maxDim);
  }
  throw new Error('Unexpected HEIF worker payload');
}
