import { bakeDcpLUT } from './color/dcp-bake.ts';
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
} from './color/hl-retinex.ts';
import {
  r2hsv,
  hsv2r,
  applyHSL,
  pcWeight,
  applyPointColors,
  hslExpandCoarse,
  bakeHslCube,
} from './color/hsl-pointcolor.ts';
import { unsharpRGBA, _mskGuidedFilter, _boxFilterJS } from './pixel/filters.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const FALLBACK_FNS: Record<string, (...args: any[]) => unknown> = {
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

let cpuWorker: Worker | null | undefined = undefined;
let cpuJobSeq = 0;
const cpuJobs = new Map<number, { res: (v: unknown) => void; rej: (e: Error) => void }>();

function getCpuWorker(): Worker | null {
  if (cpuWorker !== undefined) return cpuWorker;
  cpuWorker = null;
  if (typeof Worker === 'undefined') return null;
  try {
    const w = new Worker(new URL('./workers/cpu-pixel.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent<{ id: number; ok: boolean; r?: unknown; e?: string }>) => {
      const job = cpuJobs.get(e.data.id);
      if (!job) return;
      cpuJobs.delete(e.data.id);
      if (e.data.ok) job.res(e.data.r);
      else job.rej(new Error(e.data.e || 'pixel worker error'));
    };
    w.onerror = () => {
      cpuJobs.forEach((j) => j.rej(new Error('pixel worker failed')));
      cpuJobs.clear();
      cpuWorker = undefined;
    };
    cpuWorker = w;
  } catch {
    cpuWorker = null;
  }
  return cpuWorker;
}

export function cpuRun<T = unknown>(fnName: string, args: unknown[], transfer?: Transferable[]): Promise<T> {
  const w = getCpuWorker();
  if (!w) {
    return Promise.resolve().then(() => {
      const impl = FALLBACK_FNS[fnName];
      if (!impl) throw new Error(`Unknown pixel worker function: ${fnName}`);
      return impl(...args) as T;
    });
  }
  return new Promise<T>((res, rej) => {
    const id = ++cpuJobSeq;
    cpuJobs.set(id, { res: res as (v: unknown) => void, rej });
    try {
      w.postMessage({ id, fn: fnName, args }, transfer || []);
    } catch (e) {
      cpuJobs.delete(id);
      rej(e instanceof Error ? e : new Error(String(e)));
    }
  });
}
