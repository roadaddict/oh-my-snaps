export interface PwaUpdateBannerHandle {
  showInstalling: (progress?: number | null) => void;
  showReady: (onReload: () => void) => void;
  showReloading: () => void;
  hide: () => void;
}

export function createPwaUpdateBanner(mountParent?: HTMLElement): PwaUpdateBannerHandle {
  let root: HTMLDivElement | null = null;
  let msgEl: HTMLSpanElement | null = null;
  let reloadBtn: HTMLButtonElement | null = null;
  let dismissBtn: HTMLButtonElement | null = null;
  let barEl: HTMLSpanElement | null = null;
  let onReloadCb: (() => void) | null = null;

  const ensureMounted = (): HTMLDivElement | null => {
    if (root && root.isConnected) return root;
    const parent = mountParent ?? (typeof document !== 'undefined' ? document.body : null);
    if (!parent) return null;

    root = document.createElement('div');
    root.className = 'oms-pwa-update';
    root.setAttribute('role', 'status');
    root.setAttribute('aria-live', 'polite');
    root.setAttribute('aria-hidden', 'true');

    const dot = document.createElement('span');
    dot.className = 'oms-pwa-dot';
    dot.setAttribute('aria-hidden', 'true');

    msgEl = document.createElement('span');
    msgEl.className = 'oms-pwa-msg tabular-nums';

    reloadBtn = document.createElement('button');
    reloadBtn.type = 'button';
    reloadBtn.className = 'oms-pwa-reload-btn';
    reloadBtn.dataset.pwaReload = '';
    reloadBtn.textContent = 'Reload';
    reloadBtn.hidden = true;
    reloadBtn.addEventListener('click', () => {
      onReloadCb?.();
    });

    dismissBtn = document.createElement('button');
    dismissBtn.type = 'button';
    dismissBtn.className = 'oms-pwa-dismiss-btn';
    dismissBtn.dataset.pwaDismiss = '';
    dismissBtn.setAttribute('aria-label', 'Dismiss update notice');
    dismissBtn.textContent = '×';
    dismissBtn.hidden = true;
    dismissBtn.addEventListener('click', () => {
      hide();
    });

    const track = document.createElement('div');
    track.className = 'oms-pwa-progress';
    track.setAttribute('aria-hidden', 'true');

    barEl = document.createElement('span');
    barEl.className = 'oms-pwa-progress-bar';
    track.appendChild(barEl);

    root.append(dot, msgEl, reloadBtn, dismissBtn, track);
    parent.appendChild(root);
    return root;
  };

  const hide = () => {
    if (!root) return;
    root.classList.remove('is-show', 'is-installing', 'is-ready', 'is-reloading');
    root.setAttribute('aria-hidden', 'true');
  };

  return {
    showInstalling(progress?: number | null) {
      const el = ensureMounted();
      if (!el || !msgEl || !reloadBtn || !dismissBtn || !barEl) return;
      el.classList.remove('is-ready', 'is-reloading');
      el.classList.add('is-show', 'is-installing');
      el.setAttribute('aria-hidden', 'false');
      reloadBtn.hidden = true;
      reloadBtn.disabled = false;
      dismissBtn.hidden = true;
      onReloadCb = null;

      if (typeof progress === 'number' && Number.isFinite(progress)) {
        const pct = Math.max(0, Math.min(100, Math.round(progress * 100)));
        msgEl.textContent = `Updating studio… ${pct}%`;
        barEl.classList.remove('is-indeterminate');
        barEl.style.width = `${pct}%`;
      } else {
        msgEl.textContent = 'Updating studio…';
        barEl.style.width = '';
        barEl.classList.add('is-indeterminate');
      }
    },

    showReady(onReload: () => void) {
      const el = ensureMounted();
      if (!el || !msgEl || !reloadBtn || !dismissBtn || !barEl) return;
      onReloadCb = onReload;
      el.classList.remove('is-installing', 'is-reloading');
      el.classList.add('is-show', 'is-ready');
      el.setAttribute('aria-hidden', 'false');
      msgEl.textContent = 'Update ready';
      reloadBtn.hidden = false;
      reloadBtn.disabled = false;
      dismissBtn.hidden = false;
      barEl.classList.remove('is-indeterminate');
      barEl.style.width = '100%';
    },

    showReloading() {
      const el = ensureMounted();
      if (!el || !msgEl || !reloadBtn || !dismissBtn || !barEl) return;
      el.classList.remove('is-installing', 'is-ready');
      el.classList.add('is-show', 'is-reloading');
      el.setAttribute('aria-hidden', 'false');
      msgEl.textContent = 'Restarting…';
      reloadBtn.hidden = false;
      reloadBtn.disabled = true;
      dismissBtn.hidden = true;
      barEl.classList.remove('is-indeterminate');
      barEl.style.width = '100%';
    },

    hide,
  };
}
