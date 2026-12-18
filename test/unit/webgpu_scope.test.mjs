import test from 'node:test';
import assert from 'node:assert/strict';
import { computeHistogramCpu, createWebGpuScopeEngine } from '../../src/ts/webgpu/scope-compute.ts';

test('computeHistogramCpu counts RGB and Rec.709 luma bins accurately', () => {
  // 2 pure red pixels, 1 pure white pixel, 1 black pixel
  const rgba = new Uint8ClampedArray([
    255, 0, 0, 255,
    255, 0, 0, 255,
    255, 255, 255, 255,
    0, 0, 0, 255,
  ]);
  const res = computeHistogramCpu(rgba);
  assert.equal(res.backend, 'cpu');
  assert.equal(res.r[255], 3);
  assert.equal(res.r[0], 1);
  assert.equal(res.g[0], 3);
  assert.equal(res.g[255], 1);
  assert.equal(res.b[0], 3);
  assert.equal(res.b[255], 1);
  // Rec.709 luma of (255, 0, 0) is round(0.2126 * 255) = 54
  assert.equal(res.luma[54], 2);
  assert.equal(res.luma[255], 1);
  assert.equal(res.luma[0], 1);
  assert.equal(res.peak, 3);
});

test('computeHistogramCpu handles empty buffer safely with peak=1', () => {
  const res = computeHistogramCpu(new Uint8ClampedArray(0));
  assert.equal(res.peak, 1);
  assert.equal(res.r.length, 256);
});

test('createWebGpuScopeEngine falls back gracefully to CPU when navigator.gpu is absent', async () => {
  const engine = createWebGpuScopeEngine();
  assert.equal(await engine.init(), false);
  assert.equal(engine.isReady(), false);
  const rgba = new Uint8ClampedArray([10, 20, 30, 255, 40, 50, 60, 255]);
  const hist = await engine.computeHistogram(rgba);
  assert.equal(hist.backend, 'cpu');
  assert.equal(hist.r[10], 1);
  assert.equal(hist.r[40], 1);
  engine.dispose();
  assert.equal(engine.isReady(), false);
});
