import { hapticTap } from './haptics.ts';
import { ICONS } from './icons.ts';
import type { EditorTab } from '../engine/types.ts';

const TABS: readonly { id: EditorTab; label: string; icon: string }[] = [
  { id: 'film', label: 'Looks', icon: ICONS.aperture },
  { id: 'effects', label: 'Film', icon: ICONS.filmRoll },
  { id: 'fix', label: 'Light', icon: ICONS.sliders },
  { id: 'colour', label: 'Colour', icon: ICONS.droplet },
  { id: 'crop', label: 'Crop', icon: ICONS.crop },
];

export interface ToolbarNavHandle {
  el: HTMLElement;
  setActive: (tab: EditorTab) => void;
  setModified: (mods: Partial<Record<EditorTab, boolean>>) => void;
}

export function createToolbarNav(
  initialTab: EditorTab,
  onSelect: (tab: EditorTab, btn: HTMLButtonElement) => void,
  opts: { desktopExcludeFilm?: boolean; onTap?: (tab: EditorTab, btn: HTMLButtonElement) => void } = {},
): ToolbarNavHandle {
  const el = document.createElement('nav');
  el.className = `oms-toolbar-nav oms-fade-on-scrub${opts.desktopExcludeFilm ? ' is-desktop-no-film' : ''}`;
  el.setAttribute('aria-label', 'Editor tools');

  const btnMap = new Map<EditorTab, HTMLButtonElement>();
  for (const t of TABS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `oms-nav-btn${t.id === 'film' ? ' is-film-tab' : ''}`;
    btn.dataset.tab = t.id;
    btn.innerHTML = `<span class="oms-nav-led" aria-hidden="true"></span><span class="oms-nav-ic">${t.icon}</span><span class="oms-nav-lbl">${t.label}</span><span class="oms-nav-dot" aria-hidden="true"></span><span class="oms-nav-mod" aria-hidden="true"></span>`;
    btn.addEventListener('click', () => {
      hapticTap();
      opts.onTap?.(t.id, btn);
      onSelect(t.id, btn);
    });
    el.appendChild(btn);
    btnMap.set(t.id, btn);
  }

  const setActive = (tab: EditorTab) => {
    for (const t of TABS) {
      const btn = btnMap.get(t.id)!;
      const on = t.id === tab;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-current', on ? 'page' : 'false');
    }
  };

  const setModified = (mods: Partial<Record<EditorTab, boolean>>) => {
    for (const t of TABS) {
      const btn = btnMap.get(t.id)!;
      btn.classList.toggle('has-edit', Boolean(mods[t.id]));
    }
  };

  setActive(initialTab);
  return { el, setActive, setModified };
}
