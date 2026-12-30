import { decodeHeicInWorker } from '../ts/heif-worker-client.ts';
import { decodeRawWithFlashRaw, extractRawPreviewWithFlashRaw } from '../ts/raw/flashraw-decoder.ts';
import { generateThumbInWorker } from '../ts/thumb-worker-client.ts';
import type { PhotoExif } from './types.ts';

const RAW_EXT_RE = /\.(dng|raf|cr2|cr3|nef|arw|rw2|orf|pef|raw|nrw|srw|3fr|fff|iiq|rwl|x3f)$/i;
const isRawFileName = (name: string): boolean => RAW_EXT_RE.test(name);

export const ACCEPTED_PHOTO_ACCEPT =
  'image/*,.heic,.heif,.hif,.heics,.heifs,.avif,.tif,.tiff,.dng,.raf,.cr2,.cr3,.nef,.arw,.rw2,.orf,.pef,.raw';

const HEIF_EXT_RE = /\.(heic|heif|hif|heics|heifs)$/i;
const HEIF_BRANDS = new Set([
  'heic', 'heix', 'hevc', 'hevx',
  'heim', 'heis', 'hevm', 'hevs',
  'mif1', 'msf1',
]);

export function isHeifFile(file: File): boolean {
  return HEIF_EXT_RE.test(file.name) || /image\/hei[cf]/i.test(file.type);
}

/** Sniff ISO-BMFF ftyp box brands so Android extensionless / octet-stream HEIC/HEIF blobs are detected reliably. */
export async function sniffHeifContainer(blob: Blob): Promise<boolean> {
  try {
    const head = new Uint8Array(await blob.slice(0, 64).arrayBuffer());
    if (head.byteLength < 12) return false;
    const tag = String.fromCharCode(head[4], head[5], head[6], head[7]);
    if (tag !== 'ftyp') return false;
    const boxSize = Math.min(
      head.byteLength,
      ((head[0] << 24) | (head[1] << 16) | (head[2] << 8) | head[3]) >>> 0 || head.byteLength,
    );
    const read4 = (off: number) =>
      String.fromCharCode(head[off], head[off + 1], head[off + 2], head[off + 3]).toLowerCase();
    if (HEIF_BRANDS.has(read4(8))) return true;
    for (let off = 16; off + 4 <= boxSize; off += 4) {
      if (HEIF_BRANDS.has(read4(off))) return true;
    }
  } catch {
    // ignore read errors
  }
  return false;
}

export function isRawFile(file: File): boolean {
  return isRawFileName(file.name);
}

export function isSupportedPhotoFile(file: File): boolean {
  if (file.type.startsWith('image/')) return true;
  if (/\.(jpe?g|png|webp|avif|gif|bmp|tiff?|heic|heif|hif|heics|heifs|dng|raf|cr2|cr3|nef|arw|rw2|orf|pef|raw)$/i.test(file.name)) {
    return true;
  }
  // Android photo pickers sometimes omit both MIME and extension for HEIC/RAW content URIs;
  // allow application/octet-stream so decodeBlobToDisplay can sniff magic bytes.
  return file.type === '' || file.type === 'application/octet-stream';
}

/** Lightweight JPEG EXIF reader (Make, Model, FocalLength, FNumber, ExposureTime, ISO). */
export async function readBasicExif(blob: Blob): Promise<PhotoExif | undefined> {
  try {
    const slice = await blob.slice(0, 128 * 1024).arrayBuffer();
    const view = new DataView(slice);
    if (view.byteLength < 16 || view.getUint16(0) !== 0xffd8) return undefined;
    let offset = 2;
    while (offset + 4 < view.byteLength) {
      const marker = view.getUint16(offset);
      if (marker === 0xffe1) {
        const len = view.getUint16(offset + 2);
        const start = offset + 4;
        if (start + 6 < view.byteLength && view.getUint32(start) === 0x45786966) {
          return parseTiffExif(view, start + 6, Math.min(view.byteLength, start + len));
        }
      }
      if ((marker & 0xff00) !== 0xff00) break;
      offset += 2 + view.getUint16(offset + 2);
    }
  } catch {
    // ignore malformed headers
  }
  return undefined;
}

function parseTiffExif(view: DataView, tiffStart: number, limit: number): PhotoExif | undefined {
  const le = view.getUint16(tiffStart) === 0x4949;
  const u16 = (o: number) => (o + 2 <= limit ? view.getUint16(o, le) : 0);
  const u32 = (o: number) => (o + 4 <= limit ? view.getUint32(o, le) : 0);
  const readStr = (off: number, count: number) => {
    let s = '';
    for (let i = 0; i < count && off + i < limit; i++) {
      const c = view.getUint8(off + i);
      if (c === 0) break;
      s += String.fromCharCode(c);
    }
    return s.trim();
  };
  const readRat = (off: number): number => {
    const n = u32(off);
    const d = u32(off + 4);
    return d ? n / d : 0;
  };

  const exif: PhotoExif = {};
  let make = '';
  let model = '';
  let exifIfd = 0;

  const parseIfd = (ifdOff: number, isSub: boolean) => {
    if (!ifdOff || ifdOff + 2 > limit) return;
    const count = u16(ifdOff);
    for (let i = 0; i < count && i < 128; i++) {
      const e = ifdOff + 2 + i * 12;
      if (e + 12 > limit) break;
      const tag = u16(e);
      const cnt = u32(e + 4);
      const valOff = tiffStart + u32(e + 8);
      if (!isSub) {
        if (tag === 0x010f) make = readStr(cnt > 4 ? valOff : e + 8, cnt);
        else if (tag === 0x0110) model = readStr(cnt > 4 ? valOff : e + 8, cnt);
        else if (tag === 0x8769) exifIfd = tiffStart + u32(e + 8);
      } else {
        if (tag === 0x829a) {
          const v = readRat(valOff);
          if (v > 0) exif.shutter = v < 1 ? `1/${Math.round(1 / v)}s` : `${v.toFixed(1)}s`;
        } else if (tag === 0x829d) {
          const v = readRat(valOff);
          if (v > 0) exif.aperture = `ƒ/${v.toFixed(1).replace(/\.0$/, '')}`;
        } else if (tag === 0x8827) {
          const iso = u16(e + 8);
          if (iso > 0) exif.iso = `ISO ${iso}`;
        } else if (tag === 0x920a) {
          const fl = readRat(valOff);
          if (fl > 0) exif.focalLength = `${Math.round(fl)}mm`;
        } else if (tag === 0xa434) {
          exif.lens = readStr(valOff, cnt);
        } else if (tag === 0x9003) {
          exif.date = readStr(valOff, cnt);
        }
      }
    }
  };

  parseIfd(tiffStart + u32(tiffStart + 4), false);
  if (exifIfd) parseIfd(exifIfd, true);

  const cam = model ? (make && !model.toLowerCase().startsWith(make.toLowerCase()) ? `${make} ${model}` : model) : make;
  if (cam) exif.camera = cam;
  return Object.keys(exif).length ? exif : undefined;
}

export interface DecodedPhotoResult {
  image: HTMLCanvasElement | ImageBitmap;
  blob: Blob;
  width: number;
  height: number;
  isRaw: boolean;
  isHeif: boolean;
  rawFormat?: string;
  exif?: PhotoExif;
}

async function blobToBitmap(blob: Blob): Promise<ImageBitmap> {
  if (typeof createImageBitmap === 'function') {
    return createImageBitmap(blob, { imageOrientation: 'from-image' });
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const cv = document.createElement('canvas');
    cv.width = img.naturalWidth;
    cv.height = img.naturalHeight;
    cv.getContext('2d')?.drawImage(img, 0, 0);
    return await createImageBitmap(cv);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function decodeBlobToDisplay(
  blob: Blob,
  fileName: string,
  opts: { isHeif?: boolean } = {},
): Promise<DecodedPhotoResult> {
  const isRaw = isRawFileName(fileName);
  const exif = await readBasicExif(blob);

  if (isRaw) {
    try {
      const res = await decodeRawWithFlashRaw(blob, { half: true, timeoutMs: 25000 });
      const cv = document.createElement('canvas');
      cv.width = res.width;
      cv.height = res.height;
      const ctx = cv.getContext('2d');
      if (ctx) {
        const imgData = new ImageData(new Uint8ClampedArray(res.rgba.buffer, res.rgba.byteOffset, res.rgba.byteLength), res.width, res.height);
        ctx.putImageData(imgData, 0, 0);
      }
      const ext = fileName.split('.').pop()?.toUpperCase() || 'RAW';
      return { image: cv, blob, width: res.width, height: res.height, isRaw: true, isHeif: false, rawFormat: ext, exif };
    } catch {
      const preview = await extractRawPreviewWithFlashRaw(blob);
      if (preview) {
        const bmp = await blobToBitmap(preview);
        const ext = fileName.split('.').pop()?.toUpperCase() || 'RAW';
        return { image: bmp, blob: preview, width: bmp.width, height: bmp.height, isRaw: true, isHeif: false, rawFormat: ext, exif };
      }
      throw new Error(`Could not decode RAW file "${fileName}"`);
    }
  }

  const isHeif =
    Boolean(opts.isHeif) ||
    HEIF_EXT_RE.test(fileName) ||
    /image\/hei[cf]/i.test(blob.type) ||
    (await sniffHeifContainer(blob));

  if (isHeif) {
    // 1. Try native hardware decode first (fast on Android 14+ / Safari when supported).
    try {
      const nativeBmp = await blobToBitmap(blob);
      if (nativeBmp.width >= 32 && nativeBmp.height >= 32) {
        return { image: nativeBmp, blob, width: nativeBmp.width, height: nativeBmp.height, isRaw: false, isHeif: true, exif };
      }
      nativeBmp.close();
    } catch {
      // Native HEIF decoding unavailable (standard on Android Chrome) — fall back to libheif WASM.
    }
    // 2. Decode via libheif worker (module worker with classic Blob importScripts fallback).
    const buf = await blob.arrayBuffer();
    const decoded = await decodeHeicInWorker(buf, 2560);
    const bmp = await blobToBitmap(decoded);
    return { image: bmp, blob: decoded, width: bmp.width, height: bmp.height, isRaw: false, isHeif: true, exif };
  }

  const bmp = await blobToBitmap(blob);
  return { image: bmp, blob, width: bmp.width, height: bmp.height, isRaw: false, isHeif: false, exif };
}

export async function createThumbnailBlob(blob: Blob, maxDim = 420): Promise<Blob> {
  try {
    const workerThumb = await generateThumbInWorker(blob, maxDim, 0.8);
    if (workerThumb) return workerThumb;
  } catch {
    // fall back to main thread canvas
  }
  let bmp: ImageBitmap;
  try {
    bmp = await blobToBitmap(blob);
  } catch (err) {
    if (await sniffHeifContainer(blob)) {
      const decoded = await decodeHeicInWorker(await blob.arrayBuffer(), Math.max(maxDim, 640));
      bmp = await blobToBitmap(decoded);
    } else {
      throw err;
    }
  }
  const scale = Math.min(1, maxDim / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * scale));
  const h = Math.max(1, Math.round(bmp.height * scale));
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  cv.getContext('2d')?.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  return new Promise<Blob>((resolve, reject) => {
    cv.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Thumbnail encode failed'))),
      'image/webp',
      0.8,
    );
  });
}

export function downscaleToWorkingCanvas(
  src: HTMLCanvasElement | ImageBitmap,
  maxEdge = 2560,
): HTMLCanvasElement {
  const sw = src.width;
  const sh = src.height;
  const scale = Math.min(1, maxEdge / Math.max(sw, sh));
  const w = Math.max(1, Math.round(sw * scale));
  const h = Math.max(1, Math.round(sh * scale));
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext('2d');
  if (ctx) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(src, 0, 0, w, h);
  }
  return cv;
}
