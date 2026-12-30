import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { createOpfsBlobStore } from '../ts/opfs-store.ts';
import { createThumbnailBlob, decodeBlobToDisplay, isRawFile, isHeifFile } from './decoder.ts';
import { createDefaultEditState, hydrateEditState, hydrateHistory } from './edit-math.ts';
import type { EditState, FilmLook, HistoryState, PhotoRecord } from './types.ts';

const DB_NAME = 'oms-library-v2';
const DB_VERSION = 1;
const STORE_PHOTOS = 'photos';
const STORE_BLOBS = 'blobs';
const STORE_THUMBS = 'thumbs';
const STORE_META = 'meta';

const FAV_LOOKS_KEY = 'oms_redesign_fav_looks_v1';
const USER_LOOKS_KEY = 'oms_redesign_user_looks_v1';
const SEEDED_FLAG_KEY = 'oms_fresh_seeded_v1';

const opfs = createOpfsBlobStore();

const SAMPLE_PHOTOS: readonly {
  id: string;
  name: string;
  file: string;
  width: number;
  height: number;
  favourite: boolean;
  lookId: string;
  lookStrength: number;
  exif: { camera: string; lens: string; focalLength: string; aperture: string; shutter: string; iso: string };
}[] = [
  {
    id: 'sample-patio', name: 'Patio Portrait', file: 'portrait-patio.webp', width: 1100, height: 738,
    favourite: true, lookId: 'original', lookStrength: 100,
    exif: { camera: 'Leica M11', lens: 'Summicron-M 50mm f/2', focalLength: '50mm', aperture: 'f/2.0', shutter: '1/500s', iso: 'ISO 125' },
  },
  {
    id: 'sample-bistro', name: 'Rainy Bistro', file: 'rainy-bistro.webp', width: 1100, height: 821,
    favourite: true, lookId: 'original', lookStrength: 100,
    exif: { camera: 'Leica Q3', lens: 'Summilux 28mm f/1.7', focalLength: '28mm', aperture: 'f/1.7', shutter: '1/125s', iso: 'ISO 1600' },
  },
  {
    id: 'sample-bakery', name: 'Coffee Bakery', file: 'coffee-bakery.webp', width: 1100, height: 821,
    favourite: false, lookId: 'original', lookStrength: 100,
    exif: { camera: 'Fujifilm X100VI', lens: 'Fujinon 23mm f/2', focalLength: '35mm eq.', aperture: 'f/2.8', shutter: '1/250s', iso: 'ISO 400' },
  },
  {
    id: 'sample-alley', name: 'Mediterranean Alley', file: 'mediterranean-alley.webp', width: 821, height: 1100,
    favourite: false, lookId: 'original', lookStrength: 100,
    exif: { camera: 'Ricoh GR IIIx', lens: 'GR Lens 26.1mm f/2.8', focalLength: '40mm eq.', aperture: 'f/5.6', shutter: '1/1000s', iso: 'ISO 200' },
  },
  {
    id: 'sample-alpine', name: 'Alpine Ridge', file: 'alpine-ridge.webp', width: 1100, height: 821,
    favourite: true, lookId: 'original', lookStrength: 100,
    exif: { camera: 'Sony A7C II', lens: 'FE 35mm f/1.8', focalLength: '35mm', aperture: 'f/4.0', shutter: '1/800s', iso: 'ISO 100' },
  },
];

let dbPromise: Promise<IDBDatabase> | null = null;
const thumbUrlCache = new Map<string, string>();

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_PHOTOS)) db.createObjectStore(STORE_PHOTOS, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(STORE_BLOBS)) db.createObjectStore(STORE_BLOBS);
      if (!db.objectStoreNames.contains(STORE_THUMBS)) db.createObjectStore(STORE_THUMBS);
      if (!db.objectStoreNames.contains(STORE_META)) db.createObjectStore(STORE_META);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error ?? new Error('IndexedDB unavailable'));
    };
  });
  return dbPromise;
}

function idbReq<T>(storeName: string, mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(storeName, mode);
        const req = fn(tx.objectStore(storeName));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      }),
  );
}

async function putBlob(id: string, blob: Blob): Promise<void> {
  if (opfs.isSupported()) {
    const buf = await blob.arrayBuffer();
    const ok = await opfs.put(id, buf);
    if (ok) {
      await idbReq(STORE_META, 'readwrite', (s) => s.put(blob.type || 'application/octet-stream', `mime:${id}`));
      return;
    }
  }
  await idbReq(STORE_BLOBS, 'readwrite', (s) => s.put(blob, id));
}

async function getBlob(id: string, sampleUrl?: string): Promise<Blob | null> {
  if (opfs.isSupported()) {
    const buf = await opfs.get(id);
    if (buf) {
      const mime = (await idbReq<string | undefined>(STORE_META, 'readonly', (s) => s.get(`mime:${id}`))) || 'image/webp';
      return new Blob([buf], { type: mime });
    }
  }
  const stored = await idbReq<Blob | undefined>(STORE_BLOBS, 'readonly', (s) => s.get(id));
  if (stored instanceof Blob) return stored;
  if (sampleUrl) {
    const res = await fetch(sampleUrl);
    if (res.ok) return res.blob();
  }
  return null;
}

async function deleteBlob(id: string): Promise<void> {
  if (opfs.isSupported()) {
    await opfs.remove(id);
  }
  try {
    await idbReq(STORE_BLOBS, 'readwrite', (s) => s.delete(id));
    await idbReq(STORE_THUMBS, 'readwrite', (s) => s.delete(id));
    await idbReq(STORE_META, 'readwrite', (s) => s.delete(`mime:${id}`));
  } catch {
    // ignore
  }
  const url = thumbUrlCache.get(id);
  if (url) {
    URL.revokeObjectURL(url);
    thumbUrlCache.delete(id);
  }
}

export async function initAndListPhotos(): Promise<PhotoRecord[]> {
  let photos = await idbReq<PhotoRecord[]>(STORE_PHOTOS, 'readonly', (s) => s.getAll());
  const seeded = (() => {
    try {
      return localStorage.getItem(SEEDED_FLAG_KEY) === '1';
    } catch {
      return false;
    }
  })();

  if (photos.length === 0 && !seeded) {
    const now = Date.now();
    const seededRecords: PhotoRecord[] = SAMPLE_PHOTOS.map((s, idx) => {
      const edits = createDefaultEditState(s.width, s.height);
      edits.lookId = s.lookId;
      edits.lookStrength = s.lookStrength;
      return {
        id: s.id,
        name: s.name,
        width: s.width,
        height: s.height,
        createdAt: now - idx * 1000,
        updatedAt: now - idx * 1000,
        favourite: s.favourite,
        exported: false,
        isSample: true,
        sampleUrl: `./vendor/splash/samples/${s.file}`,
        exif: s.exif,
        edits,
      };
    });
    for (const rec of seededRecords) {
      await idbReq(STORE_PHOTOS, 'readwrite', (s) => s.put(rec));
    }
    try {
      localStorage.setItem(SEEDED_FLAG_KEY, '1');
    } catch {
      // ignore
    }
    photos = seededRecords;
  }

  return photos
    .map((p) => {
      const edits = hydrateEditState(p.edits, p.width, p.height);
      const history = p.history ? hydrateHistory(p.history, edits, p.width, p.height) : undefined;
      return { ...p, edits, ...(history ? { history } : {}) };
    })
    .sort((a, b) => b.createdAt - a.createdAt);
}

export async function getPhotoThumbUrl(photo: PhotoRecord): Promise<string> {
  if (photo.isSample && photo.sampleUrl) return photo.sampleUrl;
  const cached = thumbUrlCache.get(photo.id);
  if (cached) return cached;
  const stored = await idbReq<Blob | undefined>(STORE_THUMBS, 'readonly', (s) => s.get(photo.id));
  if (stored instanceof Blob) {
    const url = URL.createObjectURL(stored);
    thumbUrlCache.set(photo.id, url);
    return url;
  }
  const orig = await getBlob(photo.id, photo.sampleUrl);
  if (!orig) return '';
  try {
    const thumb = await createThumbnailBlob(orig, 420);
    await idbReq(STORE_THUMBS, 'readwrite', (s) => s.put(thumb, photo.id));
    const url = URL.createObjectURL(thumb);
    thumbUrlCache.set(photo.id, url);
    return url;
  } catch {
    const url = URL.createObjectURL(orig);
    thumbUrlCache.set(photo.id, url);
    return url;
  }
}

export async function getPhotoOriginalBlob(photo: PhotoRecord): Promise<Blob> {
  const b = await getBlob(photo.id, photo.sampleUrl);
  if (!b) throw new Error(`Photo "${photo.name}" could not be loaded.`);
  return b;
}

export async function importPhotoFiles(files: File[]): Promise<PhotoRecord[]> {
  const added: PhotoRecord[] = [];
  for (const file of files) {
    const id = `p-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const decoded = await decodeBlobToDisplay(file, file.name);
    // Persist the decoded JPEG blob for HEIF imports so Android Chrome/WebView never has to
    // re-decode raw HEIC bytes on reopen, gallery thumbnail fallback, or export.
    const blobToStore = decoded.isHeif && decoded.blob !== file ? decoded.blob : file;
    await putBlob(id, blobToStore);
    try {
      const thumbBlob = await createThumbnailBlob(decoded.blob, 420);
      await idbReq(STORE_THUMBS, 'readwrite', (s) => s.put(thumbBlob, id));
    } catch {
      // thumbnail fallback uses stored blob
    }
    const baseName = file.name.replace(/\.[^.]+$/, '') || file.name;
    const now = Date.now();
    const rec: PhotoRecord = {
      id,
      name: baseName,
      width: decoded.width,
      height: decoded.height,
      createdAt: now,
      updatedAt: now,
      favourite: false,
      exported: false,
      isRaw: isRawFile(file) || decoded.isRaw,
      isHeif: isHeifFile(file) || decoded.isHeif,
      rawFormat: decoded.rawFormat,
      exif: decoded.exif,
      edits: createDefaultEditState(decoded.width, decoded.height),
    };
    await idbReq(STORE_PHOTOS, 'readwrite', (s) => s.put(rec));
    added.push(rec);
    if ('close' in decoded.image && typeof decoded.image.close === 'function') {
      decoded.image.close();
    }
  }
  return added;
}

export async function savePhotoRecord(photo: PhotoRecord): Promise<void> {
  const updated: PhotoRecord = { ...photo, updatedAt: Date.now() };
  await idbReq(STORE_PHOTOS, 'readwrite', (s) => s.put(updated));
}

export async function updatePhotoEdits(
  photoId: string,
  edits: EditState,
  history?: HistoryState,
): Promise<void> {
  const rec = await idbReq<PhotoRecord | undefined>(STORE_PHOTOS, 'readonly', (s) => s.get(photoId));
  if (!rec) return;
  rec.edits = edits;
  if (history !== undefined) rec.history = history;
  rec.updatedAt = Date.now();
  await idbReq(STORE_PHOTOS, 'readwrite', (s) => s.put(rec));
}

export async function deletePhotoPermanently(photoId: string): Promise<void> {
  await idbReq(STORE_PHOTOS, 'readwrite', (s) => s.delete(photoId));
  await deleteBlob(photoId);
}

export async function exportLibraryBackupZip(photos: readonly PhotoRecord[]): Promise<Blob> {
  const entries: Record<string, Uint8Array> = {};
  const active = photos.filter((p) => !p.trashedAt);
  const manifest = { version: 2, exportedAt: new Date().toISOString(), photos: active };
  entries['manifest.json'] = strToU8(JSON.stringify(manifest, null, 2));

  for (const p of active) {
    if (p.isSample) continue;
    const blob = await getBlob(p.id, p.sampleUrl);
    if (blob) {
      entries[`blobs/${p.id}.bin`] = new Uint8Array(await blob.arrayBuffer());
    }
  }
  const zipped = zipSync(entries, { level: 0 });
  return new Blob([zipped.slice()], { type: 'application/zip' });
}

export async function restoreLibraryBackupZip(file: File): Promise<number> {
  const buf = new Uint8Array(await file.arrayBuffer());
  const files = unzipSync(buf);
  const manBytes = files['manifest.json'];
  if (!manBytes) throw new Error('Invalid backup ZIP (missing manifest.json)');
  const manifest = JSON.parse(strFromU8(manBytes)) as { photos?: PhotoRecord[] };
  const list = Array.isArray(manifest.photos) ? manifest.photos : [];
  let restored = 0;

  for (const item of list) {
    const newId = item.isSample ? item.id : `r-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    if (!item.isSample) {
      const bin = files[`blobs/${item.id}.bin`];
      if (bin) {
        await putBlob(newId, new Blob([bin.slice()]));
      }
    }
    const edits = hydrateEditState(item.edits, item.width, item.height);
    const history = item.history ? hydrateHistory(item.history, edits, item.width, item.height) : undefined;
    const rec: PhotoRecord = {
      ...item,
      id: newId,
      edits,
      ...(history ? { history } : {}),
      updatedAt: Date.now(),
    };
    await idbReq(STORE_PHOTOS, 'readwrite', (s) => s.put(rec));
    restored++;
  }
  return restored;
}

export function loadFavouriteLookIds(): string[] {
  try {
    const raw = localStorage.getItem(FAV_LOOKS_KEY);
    if (!raw) return ['classic-chrome', 'portra-400', 'gold-200', 'dehancer-vision3-500t'];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch {
    return ['classic-chrome', 'portra-400', 'gold-200', 'dehancer-vision3-500t'];
  }
}

export function saveFavouriteLookIds(ids: readonly string[]): void {
  try {
    localStorage.setItem(FAV_LOOKS_KEY, JSON.stringify(ids));
  } catch {
    // ignore
  }
}

export function loadUserLooks(): FilmLook[] {
  try {
    const raw = localStorage.getItem(USER_LOOKS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveUserLooks(looks: readonly FilmLook[]): void {
  try {
    localStorage.setItem(USER_LOOKS_KEY, JSON.stringify(looks));
  } catch {
    // ignore quota errors
  }
}
