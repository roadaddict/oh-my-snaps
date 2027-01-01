export interface PwaUpdateBannerHandle {
  showInstalling: (progress?: number | null) => void;
  showReloading: () => void;
  hide: () => void;
}

export function createPwaUpdateBanner(mountParent?: HTMLElement): PwaUpdateBannerHandle {
  let root: HTMLDivElement | null = null;
  let msgEl: HTMLSpanElement | null = null;
  let barEl: HTMLSpanElement | null = null;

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

    const track = document.createElement('div');
    track.className = 'oms-pwa-progress';
    track.setAttribute('aria-hidden', 'true');

    barEl = document.createElement('span');
    barEl.className = 'oms-pwa-progress-bar';
    track.appendChild(barEl);

    root.append(dot, msgEl, track);
    parent.appendChild(root);
    return root;
  };

  const hide = () => {
    if (!root) return;
    root.classList.remove('is-show', 'is-installing', 'is-reloading');
    root.setAttribute('aria-hidden', 'true');
  };

  return {
    showInstalling(progress?: number | null) {
      const el = ensureMounted();
      if (!el || !msgEl || !barEl) return;
      el.classList.remove('is-reloading');
      el.classList.add('is-show', 'is-installing');
      el.setAttribute('aria-hidden', 'false');

      if (typeof progress === 'number' && Number.isFinite(progress)) {
        const pct = Math.max(0, Math.min(100, Math.round(progress * 100)));
        msgEl.textContent = `Updating… ${pct}%`;
        barEl.classList.remove('is-indeterminate');
        barEl.style.width = `${pct}%`;
      } else {
        msgEl.textContent = 'Updating…';
        barEl.style.width = '';
        barEl.classList.add('is-indeterminate');
      }
    },

    showReloading() {
      const el = ensureMounted();
      if (!el || !msgEl || !barEl) return;
      el.classList.remove('is-installing');
      el.classList.add('is-show', 'is-reloading');
      el.setAttribute('aria-hidden', 'false');
      msgEl.textContent = 'Updating…';
      barEl.classList.remove('is-indeterminate');
      barEl.style.width = '100%';
    },

    hide,
  };
}
