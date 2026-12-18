export interface OpfsFileWritable {
  write(data: BufferSource | Blob | string): Promise<void>;
  close(): Promise<void>;
}

export interface OpfsFileHandleLike {
  getFile(): Promise<Blob>;
  createWritable?(): Promise<OpfsFileWritable>;
}

export interface OpfsDirectoryHandleLike {
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<OpfsDirectoryHandleLike>;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<OpfsFileHandleLike>;
  removeEntry(name: string): Promise<void>;
  values?(): AsyncIterable<unknown>;
}

export interface OpfsBlobStore {
  isSupported(): boolean;
  put(key: string, data: ArrayBuffer | Uint8Array): Promise<boolean>;
  get(key: string): Promise<ArrayBuffer | null>;
  remove(key: string): Promise<void>;
  stats(): Promise<{ count: number; bytes: number }>;
}

const BLOB_DIR = 'chromasmith-blobs';

function sanitizeKey(key: string): string {
  const cleaned = key.replace(/[^a-zA-Z0-9._-]/g, '_');
  if (!cleaned || cleaned === '.' || cleaned === '..') {
    throw new Error(`Invalid storage key: "${key}"`);
  }
  return cleaned;
}

function defaultGetRoot(): Promise<OpfsDirectoryHandleLike> {
  if (typeof navigator === 'undefined' || typeof navigator.storage?.getDirectory !== 'function') {
    return Promise.reject(new Error('OPFS unavailable'));
  }
  return navigator.storage.getDirectory() as unknown as Promise<OpfsDirectoryHandleLike>;
}

export function createOpfsBlobStore(
  getRoot: () => Promise<OpfsDirectoryHandleLike> = defaultGetRoot,
  supportedOverride?: boolean,
): OpfsBlobStore {
  let blobDirPromise: Promise<OpfsDirectoryHandleLike> | null = null;

  const hasApi = (): boolean => {
    if (typeof supportedOverride === 'boolean') return supportedOverride;
    return typeof navigator !== 'undefined' && typeof navigator.storage?.getDirectory === 'function';
  };

  async function ensureDir(): Promise<OpfsDirectoryHandleLike> {
    if (!blobDirPromise) {
      blobDirPromise = getRoot()
        .then((root) => root.getDirectoryHandle(BLOB_DIR, { create: true }))
        .catch((err) => {
          blobDirPromise = null;
          throw err;
        });
    }
    return blobDirPromise;
  }

  return {
    isSupported(): boolean {
      return hasApi();
    },

    async put(key: string, data: ArrayBuffer | Uint8Array): Promise<boolean> {
      if (!hasApi()) return false;
      try {
        const dir = await ensureDir();
        const fileHandle = await dir.getFileHandle(sanitizeKey(key) + '.bin', { create: true });
        if (typeof fileHandle.createWritable !== 'function') return false;
        const writable = await fileHandle.createWritable();
        const view = data instanceof Uint8Array ? data : new Uint8Array(data);
        const exactCopy = view.slice();
        await writable.write(exactCopy.buffer);
        await writable.close();
        const written = await fileHandle.getFile();
        if (written.size !== exactCopy.byteLength) return false;
        return true;
      } catch {
        return false;
      }
    },

    async get(key: string): Promise<ArrayBuffer | null> {
      if (!hasApi()) return null;
      try {
        const dir = await ensureDir();
        const fileHandle = await dir.getFileHandle(sanitizeKey(key) + '.bin');
        const file = await fileHandle.getFile();
        return await file.arrayBuffer();
      } catch {
        return null;
      }
    },

    async remove(key: string): Promise<void> {
      if (!hasApi()) return;
      try {
        const dir = await ensureDir();
        await dir.removeEntry(sanitizeKey(key) + '.bin');
      } catch {
        // Ignore missing entries or transient cleanup failures.
      }
    },

    async stats(): Promise<{ count: number; bytes: number }> {
      if (!hasApi()) return { count: 0, bytes: 0 };
      try {
        const dir = await ensureDir();
        if (typeof dir.values !== 'function') return { count: 0, bytes: 0 };
        let count = 0;
        let bytes = 0;
        for await (const entry of dir.values()) {
          const handle = entry as { kind?: string; getFile?: () => Promise<Blob> };
          if (handle.kind === 'file' && typeof handle.getFile === 'function') {
            const file = await handle.getFile();
            count += 1;
            bytes += file.size;
          }
        }
        return { count, bytes };
      } catch {
        return { count: 0, bytes: 0 };
      }
    },
  };
}
