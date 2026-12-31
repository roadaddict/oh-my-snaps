interface CloseWatcherLike {
  addEventListener: (type: 'close', listener: () => void) => void;
  destroy: () => void;
}

interface OverlayEntry {
  close: () => void;
}

const overlayStack: OverlayEntry[] = [];

function removeEntry(entry: OverlayEntry): void {
  const idx = overlayStack.indexOf(entry);
  if (idx >= 0) overlayStack.splice(idx, 1);
}

/**
 * Coordinates transient overlays (sheets, modals, popovers) with Android Back
 * and desktop Escape via the CloseWatcher API (with Escape keydown fallback).
 * Returns an idempotent cleanup function to call on manual dismissal so no
 * dangling CloseWatcher ever swallows the next Back press.
 */
export function registerOverlayClose(onClose: () => void): () => void {
  let closed = false;
  let watcher: CloseWatcherLike | null = null;
  let keyListener: ((e: KeyboardEvent) => void) | null = null;

  const teardown = () => {
    removeEntry(entry);
    if (watcher) {
      try {
        watcher.destroy();
      } catch {
        // Ignore already-destroyed CloseWatcher instances.
      }
      watcher = null;
    }
    if (keyListener && typeof window !== 'undefined') {
      window.removeEventListener('keydown', keyListener);
      keyListener = null;
    }
  };

  const entry: OverlayEntry = {
    close() {
      if (closed) return;
      closed = true;
      teardown();
      onClose();
    },
  };

  overlayStack.push(entry);

  const CloseWatcherCtor =
    typeof window !== 'undefined'
      ? (window as unknown as { CloseWatcher?: new () => CloseWatcherLike }).CloseWatcher
      : undefined;

  if (typeof CloseWatcherCtor === 'function') {
    try {
      watcher = new CloseWatcherCtor();
      watcher.addEventListener('close', () => {
        entry.close();
      });
    } catch {
      watcher = null;
    }
  }

  if (!watcher && typeof window !== 'undefined') {
    keyListener = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (overlayStack[overlayStack.length - 1] !== entry) return;
      e.preventDefault();
      e.stopPropagation();
      entry.close();
    };
    window.addEventListener('keydown', keyListener);
  }

  return () => {
    if (closed) return;
    closed = true;
    teardown();
  };
}

export function dismissTopOverlay(): boolean {
  const top = overlayStack[overlayStack.length - 1];
  if (!top) return false;
  top.close();
  return true;
}

export function dismissAllOverlays(): boolean {
  if (overlayStack.length === 0) return false;
  while (overlayStack.length > 0) {
    const top = overlayStack[overlayStack.length - 1];
    top.close();
  }
  return true;
}
