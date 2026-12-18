import { scanEmbeddedJpegs } from '../pixel/thumb-jpeg-scan.ts';

interface ThumbRequest {
  id: number;
  blob: Blob;
  maxDim: number;
  quality?: number;
}

interface ThumbResponse {
  id: number;
  blob: Blob | null;
}

async function decodeBitmap(blob: Blob, maxDim: number): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(blob, { resizeWidth: maxDim, resizeQuality: 'medium' });
  } catch {
    return await createImageBitmap(blob);
  }
}

async function renderThumbBlob(bm: ImageBitmap, maxDim: number, quality: number): Promise<Blob | null> {
  const k = Math.min(1, maxDim / Math.max(1, bm.width, bm.height));
  const w = Math.max(1, Math.round(bm.width * k));
  const h = Math.max(1, Math.round(bm.height * k));
  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(bm, 0, 0, w, h);
  return await canvas.convertToBlob({ type: 'image/jpeg', quality });
}

self.addEventListener('message', async (ev: MessageEvent<ThumbRequest>) => {
  const { id, blob, maxDim, quality = 0.8 } = ev.data;
  try {
    try {
      const bm = await decodeBitmap(blob, maxDim);
      try {
        const out = await renderThumbBlob(bm, maxDim, quality);
        (self as unknown as { postMessage(msg: ThumbResponse): void }).postMessage({ id, blob: out });
        return;
      } finally {
        bm.close();
      }
    } catch {
      const u = new Uint8Array(await blob.arrayBuffer());
      const candidates = scanEmbeddedJpegs(u, 4);
      for (const seg of candidates) {
        try {
          const jpgBlob = new Blob([new Uint8Array(seg)], { type: 'image/jpeg' });
          const bm = await decodeBitmap(jpgBlob, maxDim);
          try {
            const out = await renderThumbBlob(bm, maxDim, quality);
            if (out) {
              (self as unknown as { postMessage(msg: ThumbResponse): void }).postMessage({ id, blob: out });
              return;
            }
          } finally {
            bm.close();
          }
        } catch {
          // Try next embedded JPEG preview candidate.
        }
      }
      (self as unknown as { postMessage(msg: ThumbResponse): void }).postMessage({ id, blob: null });
    }
  } catch {
    (self as unknown as { postMessage(msg: ThumbResponse): void }).postMessage({ id, blob: null });
  }
});
