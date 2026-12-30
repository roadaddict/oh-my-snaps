export type ShareOutcome = 'native' | 'web-share' | 'download' | 'cancelled';

export function canUseSystemShare(): boolean {
  const cap = (typeof window !== 'undefined' ? window : undefined) as
    | { Capacitor?: { isNativePlatform?: () => boolean } }
    | undefined;
  if (cap?.Capacitor?.isNativePlatform?.()) return true;
  return typeof navigator !== 'undefined' && typeof navigator.share === 'function';
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      const comma = res.indexOf(',');
      resolve(comma >= 0 ? res.slice(comma + 1) : res);
    };
    reader.onerror = () => reject(reader.error ?? new Error('Failed to encode photo'));
    reader.readAsDataURL(blob);
  });
}

function isAbortError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; message?: string };
  if (e.name === 'AbortError') return true;
  const msg = String(e.message ?? '').toLowerCase();
  return msg.includes('cancel') || msg.includes('abort');
}

export async function shareOrDownloadPhoto(
  blob: Blob,
  filename: string,
  title: string,
): Promise<ShareOutcome> {
  const cap = (typeof window !== 'undefined' ? window : undefined) as
    | { Capacitor?: { isNativePlatform?: () => boolean } }
    | undefined;

  if (cap?.Capacitor?.isNativePlatform?.()) {
    try {
      const [{ Filesystem, Directory }, { Share }] = await Promise.all([
        import('@capacitor/filesystem'),
        import('@capacitor/share'),
      ]);
      const data = await blobToBase64(blob);
      const written = await Filesystem.writeFile({
        path: filename,
        data,
        directory: Directory.Cache,
      });
      await Share.share({
        title,
        files: [written.uri],
      });
      return 'native';
    } catch (err) {
      if (isAbortError(err)) return 'cancelled';
      // Fall through to Web Share / download if native plugin is unavailable
    }
  }

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      const file = new File([blob], filename, { type: blob.type || 'image/jpeg' });
      const ok = typeof navigator.canShare === 'function' ? navigator.canShare({ files: [file] }) : false;
      if (ok) {
        await navigator.share({ files: [file], title });
        return 'web-share';
      }
    } catch (err) {
      if (isAbortError(err)) return 'cancelled';
    }
  }

  triggerBlobDownload(blob, filename);
  return 'download';
}
