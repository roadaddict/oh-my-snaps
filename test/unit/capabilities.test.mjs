import test from 'node:test';
import assert from 'node:assert/strict';
import { detectCapabilities, formatRuntimeSummary } from '../../src/ts/capabilities.ts';

test('detectCapabilities respects environment overrides and reports WASM SIMD cleanly', () => {
  const caps = detectCapabilities({
    hasWebGL2: true,
    hasWebGPU: true,
    hasOpfs: true,
    crossOriginIsolated: true,
    hasSharedArrayBuffer: true,
    hasOffscreenCanvas: true,
    hasWasm: true,
    capacitorNative: false,
    build: '1.1217C',
  });
  assert.equal(caps.webgl2, true);
  assert.equal(caps.webgpu, true);
  assert.equal(caps.opfs, true);
  assert.equal(caps.webgpuAdapter, null);
  assert.equal(caps.build, '1.1217C');
  assert.equal(formatRuntimeSummary(caps), 'Platform [WebGL2:yes · WebGPU:api · OPFS:yes · SAB:yes · WASM-SIMD:yes]');
});

test('formatRuntimeSummary reflects non-isolated and probed WebGPU states', () => {
  const caps = detectCapabilities({
    hasWebGL2: true,
    hasWebGPU: true,
    hasOpfs: false,
    crossOriginIsolated: false,
    hasSharedArrayBuffer: true,
    hasOffscreenCanvas: false,
    hasWasm: false,
    capacitorNative: true,
    build: '1.0',
  });
  caps.webgpuAdapter = true;
  assert.equal(formatRuntimeSummary(caps), 'Platform [WebGL2:yes · WebGPU:ready · OPFS:no · SAB:no · WASM-SIMD:no]');
});
