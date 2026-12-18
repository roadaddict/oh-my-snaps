export interface ScopeHistogramResult {
  r: Uint32Array;
  g: Uint32Array;
  b: Uint32Array;
  luma: Uint32Array;
  peak: number;
  backend: 'webgpu' | 'cpu';
}

export interface WebGpuScopeEngine {
  init(): Promise<boolean>;
  isReady(): boolean;
  computeHistogram(rgba: Uint8ClampedArray | Uint8Array): Promise<ScopeHistogramResult>;
  dispose(): void;
}

interface GpuBufferLike {
  size: number;
  mapAsync(mode: number): Promise<void>;
  getMappedRange(offset?: number, size?: number): ArrayBuffer;
  unmap(): void;
  destroy(): void;
}

interface GpuComputePassLike {
  setPipeline(pipeline: unknown): void;
  setBindGroup(index: number, bindGroup: unknown): void;
  dispatchWorkgroups(x: number, y?: number, z?: number): void;
  end(): void;
}

interface GpuCommandEncoderLike {
  beginComputePass(): GpuComputePassLike;
  copyBufferToBuffer(
    src: GpuBufferLike,
    srcOffset: number,
    dst: GpuBufferLike,
    dstOffset: number,
    size: number,
  ): void;
  finish(): unknown;
}

interface GpuDeviceLike {
  createShaderModule(desc: { code: string }): unknown;
  createComputePipeline(desc: unknown): { getBindGroupLayout(index: number): unknown };
  createBuffer(desc: { size: number; usage: number }): GpuBufferLike;
  createBindGroup(desc: { layout: unknown; entries: Array<{ binding: number; resource: { buffer: GpuBufferLike } }> }): unknown;
  createCommandEncoder(): GpuCommandEncoderLike;
  queue: {
    writeBuffer(buffer: GpuBufferLike, bufferOffset: number, data: ArrayBufferView | ArrayBuffer): void;
    submit(commandBuffers: unknown[]): void;
  };
  lost?: Promise<{ reason?: string; message?: string }>;
  destroy?: () => void;
}

const WGSL_HISTOGRAM = /* wgsl */ `
@group(0) @binding(0) var<storage, read> pixels : array<u32>;
@group(0) @binding(1) var<storage, read_write> bins : array<atomic<u32>>;
struct Params {
  count : u32,
};
@group(0) @binding(2) var<uniform> params : Params;

var<workgroup> localHist : array<atomic<u32>, 1024>;

@compute @workgroup_size(64)
fn main(
  @builtin(local_invocation_id) lid : vec3<u32>,
  @builtin(global_invocation_id) gid : vec3<u32>,
) {
  for (var i : u32 = lid.x; i < 1024u; i = i + 64u) {
    atomicStore(&localHist[i], 0u);
  }
  workgroupBarrier();

  let idx = gid.x;
  if (idx < params.count) {
    let p = pixels[idx];
    let r = p & 0xffu;
    let g = (p >> 8u) & 0xffu;
    let b = (p >> 16u) & 0xffu;
    let y = min(255u, u32(0.2126 * f32(r) + 0.7152 * f32(g) + 0.0722 * f32(b) + 0.5));
    atomicAdd(&localHist[r], 1u);
    atomicAdd(&localHist[256u + g], 1u);
    atomicAdd(&localHist[512u + b], 1u);
    atomicAdd(&localHist[768u + y], 1u);
  }
  workgroupBarrier();

  for (var i : u32 = lid.x; i < 1024u; i = i + 64u) {
    let c = atomicLoad(&localHist[i]);
    if (c > 0u) {
      atomicAdd(&bins[i], c);
    }
  }
}
`;

const ZERO_BINS = new Uint32Array(1024);

// WebGPU usage/map flags (stable across WebGPU spec)
const GPU_USAGE_MAP_READ = 0x0001;
const GPU_USAGE_COPY_SRC = 0x0004;
const GPU_USAGE_COPY_DST = 0x0008;
const GPU_USAGE_UNIFORM = 0x0040;
const GPU_USAGE_STORAGE = 0x0080;
const GPU_MAP_READ = 0x0001;

export function computeHistogramCpu(rgba: Uint8ClampedArray | Uint8Array): ScopeHistogramResult {
  const r = new Uint32Array(256);
  const g = new Uint32Array(256);
  const b = new Uint32Array(256);
  const luma = new Uint32Array(256);
  const len = rgba.length - (rgba.length % 4);
  for (let i = 0; i < len; i += 4) {
    const rv = rgba[i];
    const gv = rgba[i + 1];
    const bv = rgba[i + 2];
    r[rv]++;
    g[gv]++;
    b[bv]++;
    const y = Math.min(255, Math.round(0.2126 * rv + 0.7152 * gv + 0.0722 * bv));
    luma[y]++;
  }
  let peak = 1;
  for (let i = 0; i < 256; i++) {
    if (r[i] > peak) peak = r[i];
    if (g[i] > peak) peak = g[i];
    if (b[i] > peak) peak = b[i];
  }
  return { r, g, b, luma, peak, backend: 'cpu' };
}

export function createWebGpuScopeEngine(): WebGpuScopeEngine {
  let device: GpuDeviceLike | null = null;
  let pipeline: { getBindGroupLayout(index: number): unknown } | null = null;
  let binsBuffer: GpuBufferLike | null = null;
  let readbackBuffer: GpuBufferLike | null = null;
  let paramsBuffer: GpuBufferLike | null = null;
  let pixelBuffer: GpuBufferLike | null = null;
  let pixelBufferSize = 0;
  let bindGroup: unknown = null;
  let ready = false;
  let busy = false;
  let initPromise: Promise<boolean> | null = null;
  let disposed = false;

  const releaseBuffers = () => {
    try {
      pixelBuffer?.destroy();
      binsBuffer?.destroy();
      readbackBuffer?.destroy();
      paramsBuffer?.destroy();
    } catch {
      // Ignore cleanup failures.
    }
    pixelBuffer = null;
    binsBuffer = null;
    readbackBuffer = null;
    paramsBuffer = null;
    pixelBufferSize = 0;
    bindGroup = null;
  };

  async function init(): Promise<boolean> {
    if (disposed) return false;
    if (ready && device) return true;
    if (initPromise) return initPromise;

    initPromise = (async () => {
      try {
        const nav = typeof navigator !== 'undefined' ? (navigator as unknown as { gpu?: { requestAdapter?: () => Promise<{ requestDevice?: () => Promise<GpuDeviceLike> } | null> } }) : undefined;
        const gpu = nav?.gpu;
        if (!gpu?.requestAdapter) return false;
        const adapter = await gpu.requestAdapter();
        if (!adapter?.requestDevice) return false;
        const dev = await adapter.requestDevice();
        if (disposed) {
          dev.destroy?.();
          return false;
        }
        const shaderModule = dev.createShaderModule({ code: WGSL_HISTOGRAM });
        const compPipeline = dev.createComputePipeline({
          layout: 'auto',
          compute: { module: shaderModule, entryPoint: 'main' },
        });
        const binsBytes = 1024 * 4;
        binsBuffer = dev.createBuffer({
          size: binsBytes,
          usage: GPU_USAGE_STORAGE | GPU_USAGE_COPY_SRC | GPU_USAGE_COPY_DST,
        });
        readbackBuffer = dev.createBuffer({
          size: binsBytes,
          usage: GPU_USAGE_MAP_READ | GPU_USAGE_COPY_DST,
        });
        paramsBuffer = dev.createBuffer({
          size: 16,
          usage: GPU_USAGE_UNIFORM | GPU_USAGE_COPY_DST,
        });

        device = dev;
        pipeline = compPipeline;
        ready = true;

        if (dev.lost) {
          void dev.lost.then(() => {
            ready = false;
            device = null;
            pipeline = null;
            releaseBuffers();
            initPromise = null;
          });
        }
        return true;
      } catch {
        ready = false;
        device = null;
        pipeline = null;
        releaseBuffers();
        return false;
      }
    })();

    const ok = await initPromise;
    if (!ok) initPromise = null;
    return ok;
  }

  async function computeHistogram(rgba: Uint8ClampedArray | Uint8Array): Promise<ScopeHistogramResult> {
    const pixelCount = (rgba.length / 4) | 0;
    if (!pixelCount || !ready || !device || !pipeline || !binsBuffer || !readbackBuffer || !paramsBuffer || busy) {
      return computeHistogramCpu(rgba);
    }

    busy = true;
    try {
      const byteLen = Math.max(4, pixelCount * 4);
      if (!pixelBuffer || pixelBufferSize < byteLen) {
        pixelBuffer?.destroy();
        pixelBufferSize = Math.max(byteLen, 64 * 1024);
        pixelBuffer = device.createBuffer({
          size: pixelBufferSize,
          usage: GPU_USAGE_STORAGE | GPU_USAGE_COPY_DST,
        });
        bindGroup = device.createBindGroup({
          layout: pipeline.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: { buffer: pixelBuffer } },
            { binding: 1, resource: { buffer: binsBuffer } },
            { binding: 2, resource: { buffer: paramsBuffer } },
          ],
        });
      }

      const uploadView =
        rgba.byteOffset === 0 && rgba.byteLength >= byteLen
          ? new Uint8Array(rgba.buffer, 0, byteLen)
          : new Uint8Array(rgba.subarray(0, byteLen));

      device.queue.writeBuffer(pixelBuffer, 0, uploadView);
      device.queue.writeBuffer(binsBuffer, 0, ZERO_BINS);
      device.queue.writeBuffer(paramsBuffer, 0, new Uint32Array([pixelCount, 0, 0, 0]));

      const encoder = device.createCommandEncoder();
      const pass = encoder.beginComputePass();
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, bindGroup);
      pass.dispatchWorkgroups(Math.ceil(pixelCount / 64), 1, 1);
      pass.end();
      encoder.copyBufferToBuffer(binsBuffer, 0, readbackBuffer, 0, 1024 * 4);
      device.queue.submit([encoder.finish()]);

      await readbackBuffer.mapAsync(GPU_MAP_READ);
      const mapped = new Uint32Array(readbackBuffer.getMappedRange(0, 1024 * 4));
      const r = mapped.slice(0, 256);
      const g = mapped.slice(256, 512);
      const b = mapped.slice(512, 768);
      const luma = mapped.slice(768, 1024);
      readbackBuffer.unmap();

      let peak = 1;
      for (let i = 0; i < 256; i++) {
        if (r[i] > peak) peak = r[i];
        if (g[i] > peak) peak = g[i];
        if (b[i] > peak) peak = b[i];
      }
      return { r, g, b, luma, peak, backend: 'webgpu' };
    } catch {
      try {
        readbackBuffer?.unmap();
      } catch {
        // Ignore unmap failure.
      }
      return computeHistogramCpu(rgba);
    } finally {
      busy = false;
    }
  }

  return {
    init,
    isReady: () => ready && !disposed,
    computeHistogram,
    dispose() {
      disposed = true;
      ready = false;
      releaseBuffers();
      try {
        device?.destroy?.();
      } catch {
        // Ignore device destroy error.
      }
      device = null;
      pipeline = null;
      initPromise = null;
    },
  };
}
