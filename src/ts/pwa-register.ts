const SW_RELOAD_KEY = 'csSwCoiReloaded';

export function registerPwaServiceWorker(): void {
  if (typeof window === 'undefined' || !window.isSecureContext) return;
  if (!('serviceWorker' in navigator)) return;
  const win = window as unknown as {
    __TAURI__?: unknown;
    Capacitor?: { isNativePlatform?: () => boolean };
  };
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

  const winExt = win as unknown as {
    __csCoiReloadExpected?: boolean;
    tourMaybeShow?: () => void;
  };
  const shouldAwaitCoiReload = !window.crossOriginIsolated && !reloaded;
  if (shouldAwaitCoiReload) {
    winExt.__csCoiReloadExpected = true;
  }

  let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
  const cancelPendingTourDelay = () => {
    if (fallbackTimer !== null) {
      clearTimeout(fallbackTimer);
      fallbackTimer = null;
    }
    if (reloaded) return;
    if (winExt.__csCoiReloadExpected) {
      winExt.__csCoiReloadExpected = false;
      winExt.tourMaybeShow?.();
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
    winExt.__csCoiReloadExpected = true;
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

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!window.crossOriginIsolated) {
      triggerCoiReload();
      return;
    }
    if (hadController && !swUpdateReloaded) {
      swUpdateReloaded = true;
      window.location.reload();
    }
  });

  navigator.serviceWorker
    .register('./sw.js', { scope: './' })
    .then((reg) => {
      if (!reg) {
        cancelPendingTourDelay();
        return;
      }
      if (reg.waiting) {
        reg.waiting.postMessage({ type: 'SKIP_WAITING' });
      }
      if (!window.crossOriginIsolated && reg.active && !navigator.serviceWorker.controller) {
        triggerCoiReload();
      }
      reg.addEventListener('updatefound', () => {
        const nextWorker = reg.installing;
        if (!nextWorker) return;
        nextWorker.addEventListener('statechange', () => {
          if (nextWorker.state === 'activated' && !window.crossOriginIsolated) {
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
