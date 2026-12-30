interface HeifImageHandle {
  is_primary?: () => boolean;
  get_width: () => number;
  get_height: () => number;
  display: (imgData: ImageData, cb: (result: unknown) => void) => void;
  free?: () => void;
}

interface HeifModule {
  HeifDecoder: new () => { decode: (bytes: Uint8Array) => HeifImageHandle[] };
}

interface WorkerRequest {
  id: number;
  libUrl: string;
  buffer: ArrayBuffer;
  maxDim: number;
}

type WorkerGlobal = {
  libheif?: HeifModule | (() => HeifModule);
  importScripts?: (...urls: string[]) => void;
  postMessage: (msg: unknown, transfer?: Transferable[]) => void;
  onmessage: ((ev: MessageEvent<WorkerRequest>) => void) | null;
};

const workerSelf = globalThis as unknown as WorkerGlobal;
let loadedMod: HeifModule | null = null;

async function ensureLib(libUrl: string): Promise<HeifModule> {
  if (loadedMod) return loadedMod;
  if (!workerSelf.libheif) {
    if (typeof workerSelf.importScripts === 'function') {
      workerSelf.importScripts(libUrl);
    } else {
      const res = await fetch(libUrl);
      if (!res.ok) {
        throw new Error(`Failed to load HEIF runtime (${res.status})`);
      }
      const src = await res.text();
      const evaluated = new Function(
        `${src}\n;return typeof libheif !== 'undefined' ? libheif : undefined;`,
      )() as HeifModule | (() => HeifModule) | undefined;
      if (evaluated) workerSelf.libheif = evaluated;
    }
  }
  const raw = workerSelf.libheif;
  if (!raw) throw new Error('libheif did not initialize in worker');
  loadedMod = typeof raw === 'function' ? raw() : raw;
  return loadedMod;
}

workerSelf.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const { id, libUrl, buffer, maxDim } = event.data;
  const imgsToFree: HeifImageHandle[] = [];
  try {
    const mod = await ensureLib(libUrl);
    const dec = new mod.HeifDecoder();
    const imgs = dec.decode(new Uint8Array(buffer));
    if (!imgs || !imgs.length) throw new Error('Empty HEIC image');
    imgsToFree.push(...imgs);

    const img =
      imgs.find((im) => im.is_primary?.()) ??
      [...imgs].sort((a, b) => b.get_width() * b.get_height() - a.get_width() * a.get_height())[0];
    const w = img.get_width();
    const h = img.get_height();
    if (!w || !h) throw new Error('HEIF frame has empty dimensions');
    const rgba = new Uint8ClampedArray(w * h * 4);
    const imgData =
      typeof ImageData !== 'undefined'
        ? new ImageData(rgba, w, h)
        : ({ data: rgba, width: w, height: h } as ImageData);

    await new Promise<void>((resolve, reject) => {
      img.display(imgData, (decoded) => {
        if (decoded) resolve();
        else reject(new Error('HEIC pixel decode failed'));
      });
    });

    if (typeof OffscreenCanvas !== 'undefined') {
      try {
        const srcCanvas = new OffscreenCanvas(w, h);
        const srcCtx = srcCanvas.getContext('2d');
        if (srcCtx) {
          srcCtx.putImageData(imgData, 0, 0);
          let outCanvas = srcCanvas;
          if (maxDim > 0 && Math.max(w, h) > maxDim) {
            const scale = maxDim / Math.max(w, h);
            const tw = Math.max(1, Math.round(w * scale));
            const th = Math.max(1, Math.round(h * scale));
            const scaled = new OffscreenCanvas(tw, th);
            const scaledCtx = scaled.getContext('2d');
            if (scaledCtx) {
              scaledCtx.imageSmoothingQuality = 'high';
              scaledCtx.drawImage(srcCanvas, 0, 0, tw, th);
              outCanvas = scaled;
            }
          }
          if (typeof outCanvas.convertToBlob === 'function') {
            const blob = await outCanvas.convertToBlob({ type: 'image/jpeg', quality: 0.94 });
            const jpegBuf = await blob.arrayBuffer();
            workerSelf.postMessage({ id, ok: true, mode: 'jpeg', buffer: jpegBuf }, [jpegBuf]);
            return;
          }
        }
      } catch {
        // Fall through to RGBA transfer when Android WebView OffscreenCanvas encode fails.
      }
    }

    const outBuf = rgba.buffer;
    workerSelf.postMessage({ id, ok: true, mode: 'rgba', buffer: outBuf, width: w, height: h }, [outBuf]);
  } catch (err) {
    workerSelf.postMessage({
      id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  } finally {
    for (const im of imgsToFree) {
      try {
        im.free?.();
      } catch {
        // Ignore cleanup errors from WASM image wrapper.
      }
    }
  }
};
