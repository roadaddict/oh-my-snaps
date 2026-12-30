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

function decodeHeicInClassicWorker(libUrl: string, buffer: ArrayBuffer): Promise<HeifWorkerResponse> {
  const src = `
    var loadedMod = null;
    self.onmessage = function (ev) {
      var d = ev.data;
      var imgs = [];
      try {
        if (!loadedMod) {
          self.importScripts(d.libUrl);
          var raw = self.libheif;
          if (!raw) throw new Error('libheif did not initialize');
          loadedMod = typeof raw === 'function' ? raw() : raw;
        }
        var dec = new loadedMod.HeifDecoder();
        imgs = dec.decode(new Uint8Array(d.buffer)) || [];
        if (!imgs.length) throw new Error('Empty HEIC image');
        var img = imgs.find(function (im) { return im.is_primary && im.is_primary(); }) ||
          imgs.slice().sort(function (a, b) { return b.get_width() * b.get_height() - a.get_width() * a.get_height(); })[0];
        var w = img.get_width();
        var h = img.get_height();
        if (!w || !h) throw new Error('HEIF frame has empty dimensions');
        var rgba = new Uint8ClampedArray(w * h * 4);
        var imgData = typeof ImageData !== 'undefined' ? new ImageData(rgba, w, h) : { data: rgba, width: w, height: h };
        img.display(imgData, function (decoded) {
          for (var i = 0; i < imgs.length; i++) { try { imgs[i].free && imgs[i].free(); } catch (e) {} }
          if (!decoded) {
            self.postMessage({ id: d.id, ok: false, error: 'HEIC pixel decode failed' });
            return;
          }
          self.postMessage({ id: d.id, ok: true, mode: 'rgba', buffer: rgba.buffer, width: w, height: h }, [rgba.buffer]);
        });
      } catch (err) {
        for (var j = 0; j < imgs.length; j++) { try { imgs[j].free && imgs[j].free(); } catch (e) {} }
        self.postMessage({ id: d.id, ok: false, error: err && err.message ? err.message : String(err) });
      }
    };
  `;
  const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
  return new Promise<HeifWorkerResponse>((resolve, reject) => {
    const cw = new Worker(url);
    const id = ++jobSeq;
    const cleanup = () => {
      clearTimeout(timer);
      cw.terminate();
      URL.revokeObjectURL(url);
    };
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('HEIF classic worker timed out'));
    }, 60000);
    cw.onmessage = (ev: MessageEvent<HeifWorkerResponse>) => {
      cleanup();
      if (ev.data.ok) resolve(ev.data);
      else reject(new Error(ev.data.error || 'HEIF classic worker decode failed'));
    };
    cw.onerror = () => {
      cleanup();
      reject(new Error('HEIF classic worker crashed'));
    };
    const copy = buffer.slice(0);
    cw.postMessage({ id, libUrl, buffer: copy }, [copy]);
  });
}

export async function decodeHeicInWorker(buf: ArrayBuffer, maxDim = 0): Promise<Blob> {
  if (typeof Worker === 'undefined') {
    throw new Error('Web Workers unavailable');
  }
  const libUrl = new URL('vendor/heif/libheif-bundle.js', document.baseURI).href;
  let res: HeifWorkerResponse;
  try {
    const w = getWorker();
    const transferBuf = buf.slice(0);
    res = await new Promise<HeifWorkerResponse>((resolve, reject) => {
      const id = ++jobSeq;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error('HEIF worker timed out'));
      }, 60000);
      pending.set(id, { resolve, reject, timer });
      w.postMessage({ id, libUrl, buffer: transferBuf, maxDim }, [transferBuf]);
    });
  } catch (err) {
    // Module workers cannot call importScripts and some Android WebViews block new Function().
    // Retry via a classic Blob worker that uses importScripts(libUrl) directly.
    try {
      res = await decodeHeicInClassicWorker(libUrl, buf);
    } catch {
      throw err;
    }
  }

  if (res.mode === 'jpeg' && res.buffer) {
    return new Blob([res.buffer], { type: 'image/jpeg' });
  }
  if (res.mode === 'rgba' && res.buffer && res.width && res.height) {
    return encodeRgbaToJpeg(res.buffer, res.width, res.height, maxDim);
  }
  throw new Error('Unexpected HEIF worker payload');
}
