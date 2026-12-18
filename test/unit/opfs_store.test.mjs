import test from 'node:test';
import assert from 'node:assert/strict';
import { createOpfsBlobStore } from '../../src/ts/opfs-store.ts';

function makeMockOpfs() {
  const files = new Map();
  const blobsDir = {
    async getDirectoryHandle() {
      return blobsDir;
    },
    async getFileHandle(name, opts) {
      if (!files.has(name) && !opts?.create) {
        throw new Error('NotFoundError');
      }
      return {
        async getFile() {
          const buf = files.get(name);
          if (!buf) throw new Error('NotFoundError');
          return new Blob([buf]);
        },
        async createWritable() {
          let written = new ArrayBuffer(0);
          return {
            async write(data) {
              written = data instanceof ArrayBuffer ? data.slice(0) : data;
            },
            async close() {
              files.set(name, written);
            },
          };
        },
      };
    },
    async removeEntry(name) {
      files.delete(name);
    },
    async *values() {
      for (const [name, buf] of files) {
        yield {
          kind: 'file',
          name,
          async getFile() {
            return new Blob([buf]);
          },
        };
      }
    },
  };
  return {
    files,
    async getRoot() {
      return {
        async getDirectoryHandle(dirName) {
          assert.equal(dirName, 'chromasmith-blobs');
          return blobsDir;
        },
        getFileHandle: blobsDir.getFileHandle,
        removeEntry: blobsDir.removeEntry,
      };
    },
  };
}

test('createOpfsBlobStore stores, retrieves, measures stats, and deletes entries cleanly', async () => {
  const mock = makeMockOpfs();
  const store = createOpfsBlobStore(mock.getRoot, true);
  assert.equal(store.isSupported(), true);

  const payload = new Uint8Array([10, 20, 30, 40]);
  assert.equal(await store.put('photo-1', payload), true);
  assert.equal(await store.put('photo-1.dev', new Uint8Array([1, 2])), true);

  const got = new Uint8Array(await store.get('photo-1'));
  assert.deepEqual(Array.from(got), [10, 20, 30, 40]);

  const stats = await store.stats();
  assert.deepEqual(stats, { count: 2, bytes: 6 });

  await store.remove('photo-1');
  assert.equal(await store.get('photo-1'), null);
  assert.deepEqual(await store.stats(), { count: 1, bytes: 2 });
});

test('createOpfsBlobStore fails safely when unsupported or throwing', async () => {
  const unsupported = createOpfsBlobStore(async () => {
    throw new Error('blocked');
  }, false);
  assert.equal(unsupported.isSupported(), false);
  assert.equal(await unsupported.put('k', new Uint8Array([1])), false);
  assert.equal(await unsupported.get('k'), null);
  await unsupported.remove('k');

  const failing = createOpfsBlobStore(async () => {
    throw new DOMException('QuotaExceededError');
  }, true);
  assert.equal(await failing.put('k', new Uint8Array([1])), false);
  assert.equal(await failing.get('k'), null);
});

test('createOpfsBlobStore returns false when getFile() reports mismatched size after write', async () => {
  const mismatchRoot = async () => ({
    async getDirectoryHandle() {
      return {
        async getDirectoryHandle() {
          return this;
        },
        async getFileHandle() {
          return {
            async getFile() {
              return new Blob([new Uint8Array([1])]);
            },
            async createWritable() {
              return {
                async write() {},
                async close() {},
              };
            },
          };
        },
        async removeEntry() {},
      };
    },
    async getFileHandle() {
      throw new Error('unused');
    },
    async removeEntry() {},
  });
  const store = createOpfsBlobStore(mismatchRoot, true);
  assert.equal(await store.put('mismatch', new Uint8Array([1, 2, 3, 4])), false);
});
