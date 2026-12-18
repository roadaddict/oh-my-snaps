import { bakeDcpLUT } from '../color/dcp-bake.ts';
import {
  hlClippedMask,
  hlPushPull,
  hlLabel,
  hlReconstruct,
  hlRGBA,
  drcBoxMean,
  drcGuided,
  drcRetinexBase,
  drcBuildMap,
} from '../color/hl-retinex.ts';
import {
  r2hsv,
  hsv2r,
  applyHSL,
  pcWeight,
  applyPointColors,
  hslExpandCoarse,
  bakeHslCube,
} from '../color/hsl-pointcolor.ts';
import { unsharpRGBA, _mskGuidedFilter, _boxFilterJS } from '../pixel/filters.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const FNS: Record<string, (...args: any[]) => unknown> = {
  bakeDcpLUT,
  unsharpRGBA,
  _mskGuidedFilter,
  _boxFilterJS,
  hlClippedMask,
  hlPushPull,
  hlLabel,
  hlReconstruct,
  hlRGBA,
  drcBoxMean,
  drcGuided,
  drcRetinexBase,
  drcBuildMap,
  bakeHslCube,
  hslExpandCoarse,
  applyHSL,
  applyPointColors,
  pcWeight,
  r2hsv,
  hsv2r,
};

function bufOf(r: unknown): Transferable[] {
  if (!r || typeof r !== 'object') return [];
  const obj = r as { buffer?: unknown; data?: { buffer?: unknown } };
  if (obj.buffer instanceof ArrayBuffer) return [obj.buffer];
  if (obj.data && obj.data.buffer instanceof ArrayBuffer) return [obj.data.buffer];
  return [];
}

interface CpuJobMessage {
  id: number;
  fn: string;
  args: unknown[];
}

const workerSelf = globalThis as unknown as {
  postMessage: (msg: unknown, transfer?: Transferable[]) => void;
  onmessage: ((ev: MessageEvent<CpuJobMessage>) => void) | null;
};

workerSelf.onmessage = (e: MessageEvent<CpuJobMessage>) => {
  const { id, fn, args } = e.data;
  try {
    const impl = FNS[fn];
    if (!impl) throw new Error(`Unknown pixel worker function: ${fn}`);
    const r = impl(...args);
    workerSelf.postMessage({ id, ok: true, r }, bufOf(r));
  } catch (err) {
    workerSelf.postMessage({
      id,
      ok: false,
      e: String(err instanceof Error ? err.message : err),
    });
  }
};
