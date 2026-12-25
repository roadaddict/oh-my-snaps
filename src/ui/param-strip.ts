export interface ParamStripItem {
  key: string;
  label: string;
  isModified: () => boolean;
  displayValue: () => string;
}

export interface ParamStripHandle {
  el: HTMLElement;
  sync: (activeKey: string) => void;
}

/**
 * Borderless single-line parameter selector strip with 4px optical accent dot
 * and inline modified value (never wrapped into 2-line boxes).
 */
export function createParamStrip(
  items: readonly ParamStripItem[],
  initialKey: string,
  onSelect: (key: string) => void,
): ParamStripHandle {
  const el = document.createElement('div');
  el.className = 'oms-param-strip no-scrollbar oms-fade-on-scrub';
  let activeKey = initialKey;

  const btns = new Map<string, { btn: HTMLButtonElement; val: HTMLSpanElement }>();

  for (const item of items) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'oms-param-btn';
    btn.dataset.param = item.key;

    const lbl = document.createElement('span');
    lbl.textContent = item.label;

    const val = document.createElement('span');
    val.className = 'oms-param-val tabular-nums';

    const dot = document.createElement('span');
    dot.className = 'oms-param-dot';

    btn.append(lbl, val, dot);
    btn.addEventListener('click', () => {
      activeKey = item.key;
      sync(activeKey);
      onSelect(item.key);
    });
    el.appendChild(btn);
    btns.set(item.key, { btn, val });
  }

  const sync = (nextKey: string) => {
    activeKey = nextKey;
    for (const item of items) {
      const entry = btns.get(item.key);
      if (!entry) continue;
      const mod = item.isModified();
      const on = item.key === activeKey;
      entry.btn.classList.toggle('is-active', on);
      entry.btn.classList.toggle('is-mod', mod);
      entry.btn.setAttribute('aria-pressed', String(on));
      entry.val.textContent = mod ? item.displayValue() : '';
    }
  };

  sync(initialKey);
  return { el, sync };
}
