let tiffPromise: Promise<void> | null = null;

export function ensureTiffCodec(): Promise<void> {
  if ((globalThis as { UTIF?: unknown }).UTIF) {
    return Promise.resolve();
  }
  if (tiffPromise) {
    return tiffPromise;
  }
  tiffPromise = new Promise<void>((resolve, reject) => {
    if (typeof document === 'undefined') {
      tiffPromise = null;
      reject(new Error('TIFF codec requires a DOM document'));
      return;
    }
    const existing = document.querySelector<HTMLScriptElement>('script[data-cs-codec="tiff"]');
    const script = existing || document.createElement('script');
    const cleanup = () => {
      script.removeEventListener('load', onLoad);
      script.removeEventListener('error', onError);
    };
    const onLoad = () => {
      cleanup();
      if ((globalThis as { UTIF?: unknown }).UTIF) {
        resolve();
      } else {
        tiffPromise = null;
        reject(new Error('TIFF codec loaded without defining UTIF'));
      }
    };
    const onError = () => {
      cleanup();
      if (!existing && script.parentNode) script.parentNode.removeChild(script);
      tiffPromise = null;
      reject(new Error('Failed to load TIFF codec (./assets/codecs-vendor.js)'));
    };
    script.addEventListener('load', onLoad);
    script.addEventListener('error', onError);
    if (!existing) {
      script.dataset.csCodec = 'tiff';
      script.src = './assets/codecs-vendor.js';
      script.async = true;
      document.head.appendChild(script);
    }
  });
  return tiffPromise;
}
