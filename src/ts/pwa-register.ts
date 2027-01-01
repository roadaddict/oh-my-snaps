import { createPwaUpdateBanner } from './pwa-update-banner.ts';

const SW_RELOAD_KEY = 'csSwCoiReloaded';

export function registerPwaServiceWorker(): void {
  if (typeof window === 'undefined' || !window.isSecureContext) return;
  const win = window as unknown as {
    __TAURI__?: unknown;
    Capacitor?: { isNativePlatform?: () => boolean };
    __omsPwaUpdatePreview?: (state: 'installing' | 'reloading' | 'hide', progress?: number | null) => void;
    __csCoiReloadExpected?: boolean;
    tourMaybeShow?: () => void;
  };
  const banner = createPwaUpdateBanner();
  win.__omsPwaUpdatePreview = (state, progress) => {
    if (state === 'installing') banner.showInstalling(progress);
    else if (state === 'reloading') banner.showReloading();
    else banner.hide();
  };

  if (!('serviceWorker' in navigator)) return;
  if (win.__TAURI__ || win.Capacitor?.isNativePlatform?.()) return;

  const isProd = Boolean(
    (import.meta as unknown as { env?: { PROD?: boolean } }).env?.PROD,
  );
  if (!isProd) return;

  if (window.crossOriginIsolated) {
    try {
      sessionStorage.removeItem(SW_RELOAD_KEY);
    } catch {
      // Ignore storage failures.
    }
  }

  let reloaded = false;
  try {
    reloaded = Boolean(sessionStorage.getItem(SW_RELOAD_KEY));
  } catch {
    reloaded = false;
  }

  const shouldAwaitCoiReload = !window.crossOriginIsolated && !reloaded;
  if (shouldAwaitCoiReload) {
    win.__csCoiReloadExpected = true;
  }

  let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
  const cancelPendingTourDelay = () => {
    if (fallbackTimer !== null) {
      clearTimeout(fallbackTimer);
      fallbackTimer = null;
    }
    if (reloaded) return;
    if (win.__csCoiReloadExpected) {
      win.__csCoiReloadExpected = false;
      win.tourMaybeShow?.();
    }
  };

  if (shouldAwaitCoiReload) {
    fallbackTimer = setTimeout(cancelPendingTourDelay, 5000);
  }

  const hadController = Boolean(navigator.serviceWorker.controller);
  let swUpdateReloaded = false;

  const triggerCoiReload = () => {
    if (window.crossOriginIsolated || reloaded) return;
    reloaded = true;
    win.__csCoiReloadExpected = true;
    if (fallbackTimer !== null) {
      clearTimeout(fallbackTimer);
      fallbackTimer = null;
    }
    try {
      sessionStorage.setItem(SW_RELOAD_KEY, '1');
    } catch {
      // Ignore storage failures.
    }
    window.location.reload();
  };

  const applyWorkerUpdate = (worker: ServiceWorker, immediate = false) => {
    banner.showReloading();
    if (immediate) {
      worker.postMessage({ type: 'SKIP_WAITING' });
      return;
    }
    window.setTimeout(() => {
      worker.postMessage({ type: 'SKIP_WAITING' });
    }, 220);
  };

  navigator.serviceWorker.addEventListener('message', (event) => {
    const data = event.data as { type?: string; done?: number; total?: number } | undefined;
    if (data?.type === 'OMS_SW_PROGRESS' && hadController) {
      const total = Math.max(1, Number(data.total) || 1);
      const done = Math.max(0, Number(data.done) || 0);
      banner.showInstalling(done / total);
    }
  });

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController && !swUpdateReloaded) {
      swUpdateReloaded = true;
      window.location.reload();
      return;
    }
    if (!window.crossOriginIsolated) {
      triggerCoiReload();
    }
  });

  navigator.serviceWorker
    .register('./sw.js', { scope: './', updateViaCache: 'none' })
    .then((reg) => {
      if (!reg) {
        cancelPendingTourDelay();
        return;
      }
      if (reg.waiting) {
        if (hadController) applyWorkerUpdate(reg.waiting, true);
        else reg.waiting.postMessage({ type: 'SKIP_WAITING' });
      }
      if (!window.crossOriginIsolated && reg.active && !navigator.serviceWorker.controller) {
        triggerCoiReload();
      }
      let lastUpdateCheck = Date.now();
      const checkForUpdate = () => {
        lastUpdateCheck = Date.now();
        void reg.update().catch(() => {});
      };
      checkForUpdate();
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && Date.now() - lastUpdateCheck >= 30_000) {
          checkForUpdate();
        }
      });
      window.addEventListener('online', checkForUpdate);
      reg.addEventListener('updatefound', () => {
        const nextWorker = reg.installing;
        if (!nextWorker) return;
        if (hadController) {
          banner.showInstalling(null);
        }
        nextWorker.addEventListener('statechange', () => {
          if (nextWorker.state === 'installed' && navigator.serviceWorker.controller) {
            applyWorkerUpdate(nextWorker);
          } else if (nextWorker.state === 'redundant' && hadController) {
            banner.hide();
          } else if (nextWorker.state === 'activated' && !window.crossOriginIsolated) {
            triggerCoiReload();
          }
        });
      });
    })
    .catch((err) => {
      cancelPendingTourDelay();
      console.warn('Service worker registration failed:', err);
    });
}
