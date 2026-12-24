import '../styles/oms-redesign.css';
import { detectCapabilities, formatRuntimeSummary, probeWebGpu } from './capabilities.ts';
import { createOpfsBlobStore } from './opfs-store.ts';
import { decodeHeicInWorker } from './heif-worker-client.ts';
import { ensureTiffCodec } from './lazy-loaders.ts';
import { generateThumbInWorker } from './thumb-worker-client.ts';
import { createWebGpuScopeEngine } from './webgpu/scope-compute.ts';
import { registerPwaServiceWorker } from './pwa-register.ts';
import { installLegacyBridge } from './legacy-bridge.ts';
import { installDehancerBridge } from './dehancer/dehancer-looks.ts';
import { initOmsTheme } from './oms-theme.ts';
import { initOmsShell } from './oms-shell.ts';

installLegacyBridge();
installDehancerBridge();
initOmsTheme();
initOmsShell();
registerPwaServiceWorker();

declare global {
  interface Window {
    ChromasmithPlatform?: ReturnType<typeof detectCapabilities>;
    ChromasmithStorage?: ReturnType<typeof createOpfsBlobStore>;
    ChromasmithWebGpu?: ReturnType<typeof createWebGpuScopeEngine>;
    __csDomLoaded?: boolean;
    __csDecodeHeicWorker?: (buf: ArrayBuffer, maxDim?: number) => Promise<Blob>;
    __csEnsureTiffCodec?: () => Promise<void>;
    __csGenerateThumbWorker?: (blob: Blob, maxDim?: number, quality?: number) => Promise<Blob | null>;
    __csDecodeRawFlashRaw?: (
      input: Blob | Uint8Array,
      opts?: { half?: boolean; useEmbeddedDcp?: boolean; colorSpace?: 'srgb' | 'display-p3' | 'adobe-rgb' | 'prophoto' | 'rec2020'; timeoutMs?: number },
    ) => Promise<import('./raw/flashraw-decoder.ts').FlashRawDecodeResult>;
    __csExtractRawPreview?: (input: Blob | Uint8Array) => Promise<Blob | null>;
    __csCpuRun?: (fnName: string, args: unknown[], transfer?: Transferable[]) => Promise<unknown>;
    log?: (msg: string, level?: string) => void;
  }
}

if (typeof document !== 'undefined') {
  window.__csDomLoaded = document.readyState === 'complete';
  if (!window.__csDomLoaded) {
    document.addEventListener(
      'DOMContentLoaded',
      () => {
        window.__csDomLoaded = true;
      },
      { once: true },
    );
  }
}

const caps = detectCapabilities();
const opfsStore = createOpfsBlobStore();
const webGpuScopes = createWebGpuScopeEngine();

window.ChromasmithPlatform = caps;
window.ChromasmithStorage = opfsStore;
window.ChromasmithWebGpu = webGpuScopes;
window.__csDecodeHeicWorker = decodeHeicInWorker;
window.__csEnsureTiffCodec = ensureTiffCodec;
window.__csGenerateThumbWorker = generateThumbInWorker;
window.__csDecodeRawFlashRaw = async (input, opts) =>
  (await import('./raw/flashraw-decoder.ts')).decodeRawWithFlashRaw(input, opts);
window.__csExtractRawPreview = async (input) =>
  (await import('./raw/flashraw-decoder.ts')).extractRawPreviewWithFlashRaw(input);

void probeWebGpu(caps).then(async (hasAdapter) => {
  if (hasAdapter) {
    caps.webgpuCompute = await webGpuScopes.init();
  } else {
    caps.webgpuCompute = false;
  }
  window.log?.(formatRuntimeSummary(caps), 'info');
});
