/**
 * Cross-platform light tactile feedback helper.
 * Uses navigator.vibrate() on Android/Chrome and falls back to the iOS 17.4+ Safari
 * `<input type="checkbox" switch>` label click trick on touch WebKit devices.
 */

let lastTickTs = 0;
let lastDetentTs = 0;
let lastTapTs = 0;
let iosSwitchLabel: HTMLLabelElement | null | undefined;

function getIosSwitchLabel(): HTMLLabelElement | null {
  if (iosSwitchLabel !== undefined) return iosSwitchLabel;
  if (typeof document === 'undefined' || typeof navigator === 'undefined') {
    iosSwitchLabel = null;
    return null;
  }
  const ua = navigator.userAgent || '';
  const isTouchMac = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  const isIos = /iP(hone|ad|od)/.test(ua) || isTouchMac;
  if (!isIos) {
    iosSwitchLabel = null;
    return null;
  }
  try {
    const label = document.createElement('label');
    label.setAttribute('aria-hidden', 'true');
    label.style.cssText = 'position:fixed;left:-9999px;top:-9999px;opacity:0;pointer-events:none;width:1px;height:1px;overflow:hidden;';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.setAttribute('switch', '');
    input.tabIndex = -1;
    label.appendChild(input);
    document.body.appendChild(label);
    iosSwitchLabel = label;
  } catch {
    iosSwitchLabel = null;
  }
  return iosSwitchLabel;
}

function trigger(ms: number): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(ms);
      return;
    }
    const label = getIosSwitchLabel();
    if (label) label.click();
  } catch {
    // Ignore unsupported or blocked haptic APIs
  }
}

/** Subtle detent tick while scrubbing dials or pads (throttled >= 28ms). */
export function hapticTick(): void {
  const now = performance.now();
  if (now - lastTickTs < 28) return;
  lastTickTs = now;
  trigger(4);
}

/** Crisp snap pulse when crossing zero/default or resetting a control. */
export function hapticDetent(): void {
  const now = performance.now();
  if (now - lastDetentTs < 15) return;
  lastDetentTs = now;
  lastTickTs = now;
  trigger(8);
}

/** Light UI tap for tabs, looks, Undo/Redo, toggles, and spot selection. */
export function hapticTap(): void {
  const now = performance.now();
  if (now - lastTapTs < 20) return;
  lastTapTs = now;
  trigger(5);
}
