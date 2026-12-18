import test from 'node:test';
import assert from 'node:assert/strict';
import { scanEmbeddedJpegs } from '../../src/ts/pixel/thumb-jpeg-scan.ts';
import { generateThumbInWorker } from '../../src/ts/thumb-worker-client.ts';

test('scanEmbeddedJpegs returns largest valid SOI..EOI slices first and trims trailing bytes', () => {
  // Construct buffer with small valid JPEG (8 bytes), filler, and large valid JPEG (16 bytes + 4 trailing garbage bytes).
  const buf = new Uint8Array(60);
  // Small JPEG at offset 2..10
  buf.set([0xff, 0xd8, 0xff, 0xe0, 0x01, 0x02, 0xff, 0xd9], 2);
  // Large JPEG at offset 18..40 (trailing non-EOI garbage at 40..44)
  buf.set([0xff, 0xd8, 0xff, 0xe1, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 0xff, 0xd9, 0xaa, 0xbb], 18);

  const segs = scanEmbeddedJpegs(buf, 4);
  assert.equal(segs.length, 2);
  // First candidate should be the larger segment (starting with FF D8 FF E1 and ending at FF D9)
  assert.equal(segs[0][0], 0xff);
  assert.equal(segs[0][3], 0xe1);
  assert.equal(segs[0][segs[0].length - 2], 0xff);
  assert.equal(segs[0][segs[0].length - 1], 0xd9);
  assert.equal(segs[0].length, 18);

  // Second candidate is the smaller segment
  assert.equal(segs[1][3], 0xe0);
  assert.equal(segs[1].length, 8);
});

test('scanEmbeddedJpegs skips truncated JPEGs and respects maxSegments', () => {
  const buf = new Uint8Array([
    0xff, 0xd8, 0xff, 0xe0, 1, 2, // missing EOI
    0xff, 0xd8, 0xff, 0xe1, 1, 2, 0xff, 0xd9,
    0xff, 0xd8, 0xff, 0xe2, 1, 2, 3, 4, 0xff, 0xd9,
  ]);
  const segs = scanEmbeddedJpegs(buf, 1);
  assert.equal(segs.length, 1);
  assert.equal(segs[0][3], 0xe2);
  assert.deepEqual(scanEmbeddedJpegs(new Uint8Array([1, 2, 3, 4])), []);
});

test('generateThumbInWorker returns null gracefully when Worker/OffscreenCanvas are absent', async () => {
  const out = await generateThumbInWorker(new Blob([new Uint8Array([1, 2, 3])]), 360);
  assert.equal(out, null);
});
