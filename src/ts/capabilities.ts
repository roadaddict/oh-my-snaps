export interface PlatformCapabilities {
  webgl2: boolean;
  webgpu: boolean;
  webgpuAdapter: boolean | null;
  webgpuCompute: boolean | null;
  opfs: boolean;
  crossOriginIsolated: boolean;
  sharedArrayBuffer: boolean;
  offscreenCanvas: boolean;
  wasmSimd: boolean;
  capacitorNative: boolean;
  build: string;
}

export interface CapabilityEnvironment {
  hasWebGL2?: boolean;
  hasWebGPU?: boolean;
  hasOpfs?: boolean;
  crossOriginIsolated?: boolean;
  hasSharedArrayBuffer?: boolean;
  hasOffscreenCanvas?: boolean;
  hasWasm?: boolean;
  capacitorNative?: boolean;
  build?: string;
}

const WASM_SIMD_PROBE = new Uint8Array([
  0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
  0x01, 0x05, 0x01, 0x60, 0x00, 0x01, 0x7b,
  0x03, 0x02, 0x01, 0x00,
  0x0a, 0x0a, 0x01, 0x08, 0x00, 0xfd, 0x0c,
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  0x0b,
]);

function checkWasmSimd(): boolean {
  try {
    return typeof WebAssembly !== 'undefined' && WebAssembly.validate(WASM_SIMD_PROBE);
  } catch {
    return false;
  }
}

function checkWebGL2(): boolean {
  try {
    if (typeof document === 'undefined') return false;
    const canvas = document.createElement('canvas');
    return !!(canvas.getContext('webgl2') || canvas.getContext('experimental-webgl2'));
  } catch {
    return false;
  }
}

export function detectCapabilities(env?: CapabilityEnvironment): PlatformCapabilities {
  const g = globalThis as Record<string, unknown>;
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  const win = typeof window !== 'undefined' ? (window as unknown as Record<string, unknown>) : undefined;
  const cap = win?.Capacitor as { isNativePlatform?: () => boolean } | undefined;

  return {
    webgl2: env?.hasWebGL2 ?? checkWebGL2(),
    webgpu: env?.hasWebGPU ?? !!(nav && 'gpu' in nav),
    webgpuAdapter: null,
    webgpuCompute: null,
    opfs: env?.hasOpfs ?? (typeof nav?.storage?.getDirectory === 'function'),
    crossOriginIsolated: env?.crossOriginIsolated ?? Boolean(g.crossOriginIsolated),
    sharedArrayBuffer: env?.hasSharedArrayBuffer ?? (typeof SharedArrayBuffer !== 'undefined'),
    offscreenCanvas: env?.hasOffscreenCanvas ?? (typeof OffscreenCanvas !== 'undefined'),
    wasmSimd: env?.hasWasm ?? checkWasmSimd(),
    capacitorNative: env?.capacitorNative ?? Boolean(cap?.isNativePlatform?.()),
    build: env?.build ?? (typeof g.BUILD === 'string' ? g.BUILD : 'dev'),
  };
}

export async function probeWebGpu(caps: PlatformCapabilities): Promise<boolean> {
  try {
    const gpu = (navigator as unknown as { gpu?: { requestAdapter?: () => Promise<unknown> } }).gpu;
    if (!gpu?.requestAdapter) {
      caps.webgpuAdapter = false;
      return false;
    }
    const adapter = await gpu.requestAdapter();
    caps.webgpuAdapter = Boolean(adapter);
    return caps.webgpuAdapter;
  } catch {
    caps.webgpuAdapter = false;
    return false;
  }
}

export function formatRuntimeSummary(caps: PlatformCapabilities): string {
  const parts = [
    `WebGL2:${caps.webgl2 ? 'yes' : 'no'}`,
    `WebGPU:${caps.webgpuAdapter === true ? 'ready' : caps.webgpu ? 'api' : 'no'}`,
    `OPFS:${caps.opfs ? 'yes' : 'no'}`,
    `SAB:${caps.sharedArrayBuffer && caps.crossOriginIsolated ? 'yes' : 'no'}`,
    `WASM-SIMD:${caps.wasmSimd ? 'yes' : 'no'}`,
  ];
  return `Platform [${parts.join(' · ')}]`;
}
