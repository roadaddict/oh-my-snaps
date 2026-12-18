export interface FlashRawWorkerDecodeReq {
  id: number;
  action: 'decode';
  bytes: ArrayBuffer;
  half?: boolean;
  useEmbeddedDcp?: boolean;
  colorSpace?: 'srgb' | 'display-p3' | 'adobe-rgb' | 'prophoto' | 'rec2020';
}

export interface FlashRawWorkerPreviewReq {
  id: number;
  action: 'preview';
  bytes: ArrayBuffer;
}

export type FlashRawWorkerRequest = FlashRawWorkerDecodeReq | FlashRawWorkerPreviewReq;

export interface FlashRawDecodePayload {
  width: number;
  height: number;
  rgba: Uint8ClampedArray<ArrayBuffer>;
  orientation: number;
  make: string;
  model: string;
  iso: number | null;
  backend: string;
  binary: string;
  usedEmbeddedDcp: boolean;
  ms: number;
}

export type FlashRawWorkerReply =
  | { id: number; ok: true; action: 'decode'; result: FlashRawDecodePayload }
  | { id: number; ok: true; action: 'preview'; preview: { data: Uint8Array<ArrayBuffer>; mimeType: string } | null }
  | { id: number; ok: false; error: string };

const workerPost = (msg: FlashRawWorkerReply, transfer?: Transferable[]) => {
  (self as unknown as { postMessage(m: FlashRawWorkerReply, t?: Transferable[]): void }).postMessage(msg, transfer);
};

self.addEventListener('message', async (ev: MessageEvent<FlashRawWorkerRequest>) => {
  const req = ev.data;
  try {
    const { FlashRaw } = await import('flashraw');
    const raw = await FlashRaw.open(new Uint8Array(req.bytes));
    try {
      if (req.action === 'preview') {
        const prev = await raw.preview();
        if (!prev || !prev.data?.byteLength) {
          workerPost({ id: req.id, ok: true, action: 'preview', preview: null });
          return;
        }
        const data =
          prev.data.byteOffset === 0 && prev.data.byteLength === prev.data.buffer.byteLength
            ? prev.data
            : prev.data.slice();
        workerPost(
          {
            id: req.id,
            ok: true,
            action: 'preview',
            preview: { data, mimeType: prev.mimeType || 'image/jpeg' },
          },
          [data.buffer],
        );
        return;
      }

      const t0 = performance.now();
      const meta = raw.metadata;
      const colorSpace = req.colorSpace ?? 'srgb';
      const demosaic = req.half ? ('half-size' as const) : ('auto' as const);
      let usedEmbeddedDcp = Boolean(req.useEmbeddedDcp && meta?.dng?.profile);
      let frame;
      try {
        frame = await raw.decode({
          output: 'rgba8',
          demosaic,
          colorSpace,
          ...(usedEmbeddedDcp ? { cameraProfile: 'embedded' as const } : {}),
        });
      } catch (err) {
        if (!usedEmbeddedDcp) throw err;
        usedEmbeddedDcp = false;
        frame = await raw.decode({
          output: 'rgba8',
          demosaic,
          colorSpace,
        });
      }

      const rgba =
        frame.data.byteOffset === 0 && frame.data.byteLength === frame.data.buffer.byteLength
          ? frame.data
          : new Uint8ClampedArray(frame.data);

      const backendDesc =
        frame.backend.decode +
        (frame.backend.fallbackReason ? ` — ${frame.backend.fallbackReason}` : '');

      workerPost(
        {
          id: req.id,
          ok: true,
          action: 'decode',
          result: {
            width: frame.width,
            height: frame.height,
            rgba,
            orientation: frame.orientation,
            make: meta.camera?.make || '',
            model: meta.camera?.model || '',
            iso: meta.exposure?.iso ?? null,
            backend: backendDesc,
            binary: frame.backend.binary,
            usedEmbeddedDcp,
            ms: Math.round(performance.now() - t0),
          },
        },
        [rgba.buffer],
      );
    } finally {
      raw.close();
    }
  } catch (err) {
    workerPost({
      id: req.id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
});
