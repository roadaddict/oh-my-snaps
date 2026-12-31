import type { EditorTab } from '../engine/types.ts';

export type GalleryMode = 'all' | 'fav' | 'trash';
export type EditorSubRoute = 'whole' | 'spot' | 'curves' | 'heal' | 'basic' | 'hsl' | 'wheels' | 'match';

export type AppRoute =
  | { view: 'gallery'; mode: GalleryMode; selecting?: boolean }
  | { view: 'editor'; photoId: string; tab: EditorTab; sub?: EditorSubRoute };

export interface HistoryLike {
  replaceState: (data: unknown, unused: string, url?: string | URL | null) => void;
  pushState: (data: unknown, unused: string, url?: string | URL | null) => void;
  go: (delta?: number) => void;
  back: () => void;
}

export interface HistoryWindowLike {
  history: HistoryLike;
  addEventListener: (type: 'popstate', listener: (ev: PopStateEvent) => void) => void;
  removeEventListener: (type: 'popstate', listener: (ev: PopStateEvent) => void) => void;
  document?: { title: string };
}

interface StoredNavState {
  __omsNav: 1;
  id: number;
  route: AppRoute;
}

export interface AppHistoryController {
  init: (initialRoute: AppRoute, onPop: (route: AppRoute) => void) => void;
  push: (route: AppRoute) => void;
  replace: (route: AppRoute) => void;
  backTo: (predicate: (route: AppRoute) => boolean, fallbackRoute: AppRoute) => boolean;
  backIfPrevious: (target: AppRoute) => boolean;
  canGoBack: () => boolean;
  getCurrent: () => AppRoute;
  dispose: () => void;
}

const DEFAULT_GALLERY_ROUTE: AppRoute = { view: 'gallery', mode: 'all', selecting: false };

function isStoredNavState(val: unknown): val is StoredNavState {
  if (!val || typeof val !== 'object') return false;
  const obj = val as Record<string, unknown>;
  if (obj.__omsNav !== 1 || typeof obj.id !== 'number' || !obj.route || typeof obj.route !== 'object') {
    return false;
  }
  const route = obj.route as Record<string, unknown>;
  return route.view === 'gallery' || (route.view === 'editor' && typeof route.photoId === 'string');
}

export function normalizeRoute(route: AppRoute): AppRoute {
  if (route.view === 'gallery') {
    const mode: GalleryMode = route.mode === 'fav' || route.mode === 'trash' ? route.mode : 'all';
    return { view: 'gallery', mode, selecting: Boolean(route.selecting) };
  }
  const tab: EditorTab = route.tab;
  let sub: EditorSubRoute | undefined;
  if (tab === 'fix') {
    if (route.sub === 'spot' || route.sub === 'curves' || route.sub === 'heal') {
      sub = route.sub;
    }
  } else if (tab === 'colour') {
    if (route.sub === 'hsl' || route.sub === 'wheels' || route.sub === 'match') {
      sub = route.sub;
    }
  }
  return sub ? { view: 'editor', photoId: route.photoId, tab, sub } : { view: 'editor', photoId: route.photoId, tab };
}

export function routesEqual(a: AppRoute, b: AppRoute): boolean {
  const na = normalizeRoute(a);
  const nb = normalizeRoute(b);
  if (na.view !== nb.view) return false;
  if (na.view === 'gallery' && nb.view === 'gallery') {
    return na.mode === nb.mode && Boolean(na.selecting) === Boolean(nb.selecting);
  }
  if (na.view === 'editor' && nb.view === 'editor') {
    return na.photoId === nb.photoId && na.tab === nb.tab && na.sub === nb.sub;
  }
  return false;
}

export function routeTitle(route: AppRoute): string {
  const n = normalizeRoute(route);
  if (n.view === 'gallery') {
    if (n.selecting) return 'Oh My Snaps · Select';
    if (n.mode === 'fav') return 'Oh My Snaps · Favourites';
    if (n.mode === 'trash') return 'Oh My Snaps · Trash';
    return 'Oh My Snaps';
  }
  switch (n.tab) {
    case 'film':
      return 'Oh My Snaps · Looks';
    case 'effects':
      return 'Oh My Snaps · Film';
    case 'fix':
      if (n.sub === 'curves') return 'Oh My Snaps · Light · Curves';
      if (n.sub === 'spot') return 'Oh My Snaps · Light · Spot';
      if (n.sub === 'heal') return 'Oh My Snaps · Light · Heal';
      return 'Oh My Snaps · Light';
    case 'colour':
      if (n.sub === 'hsl') return 'Oh My Snaps · Colour · HSL';
      if (n.sub === 'wheels') return 'Oh My Snaps · Colour · Wheels';
      if (n.sub === 'match') return 'Oh My Snaps · Colour · Match';
      return 'Oh My Snaps · Colour';
    case 'crop':
      return 'Oh My Snaps · Crop';
  }
}

export function createAppHistory(win?: HistoryWindowLike): AppHistoryController {
  const target: HistoryWindowLike | undefined =
    win ?? (typeof window !== 'undefined' ? (window as unknown as HistoryWindowLike) : undefined);

  let trail: { id: number; route: AppRoute }[] = [{ id: 0, route: DEFAULT_GALLERY_ROUTE }];
  let cursor = 0;
  let nextId = 1;
  let applyingPop = false;
  let onPopCb: ((route: AppRoute) => void) | null = null;
  let attached = false;

  const setTitle = (route: AppRoute) => {
    const doc = target?.document;
    if (doc) doc.title = routeTitle(route);
  };

  const handlePopState = (ev: PopStateEvent) => {
    if (!onPopCb) return;
    const raw = ev?.state;
    let nextRoute: AppRoute;
    if (isStoredNavState(raw)) {
      const idx = trail.findIndex((e) => e.id === raw.id);
      if (idx >= 0) {
        cursor = idx;
        nextRoute = trail[cursor].route;
      } else {
        nextRoute = normalizeRoute(raw.route);
        trail = [{ id: raw.id, route: nextRoute }];
        cursor = 0;
        if (raw.id >= nextId) nextId = raw.id + 1;
      }
    } else {
      cursor = 0;
      nextRoute = trail[0]?.route ?? DEFAULT_GALLERY_ROUTE;
    }
    setTitle(nextRoute);
    applyingPop = true;
    try {
      onPopCb(nextRoute);
    } finally {
      applyingPop = false;
    }
  };

  return {
    init(initialRoute, onPop) {
      const norm = normalizeRoute(initialRoute);
      onPopCb = onPop;
      trail = [{ id: 0, route: norm }];
      cursor = 0;
      nextId = 1;
      setTitle(norm);
      if (target) {
        const state: StoredNavState = { __omsNav: 1, id: 0, route: norm };
        // Always replaceState on boot (never pushState without user activation)
        // to comply with Chromium's History Manipulation Intervention.
        target.history.replaceState(state, '');
        if (!attached) {
          target.addEventListener('popstate', handlePopState);
          attached = true;
        }
      }
    },

    push(route) {
      if (applyingPop) return;
      const norm = normalizeRoute(route);
      const current = trail[cursor]?.route;
      if (current && routesEqual(current, norm)) return;
      trail = trail.slice(0, cursor + 1);
      const id = nextId++;
      trail.push({ id, route: norm });
      cursor = trail.length - 1;
      setTitle(norm);
      if (target) {
        const state: StoredNavState = { __omsNav: 1, id, route: norm };
        target.history.pushState(state, '');
      }
    },

    replace(route) {
      const norm = normalizeRoute(route);
      const entry = trail[cursor];
      if (!entry) {
        trail = [{ id: 0, route: norm }];
        cursor = 0;
      } else {
        entry.route = norm;
      }
      const id = trail[cursor].id;
      setTitle(norm);
      if (target) {
        const state: StoredNavState = { __omsNav: 1, id, route: norm };
        target.history.replaceState(state, '');
      }
    },

    backTo(predicate, fallbackRoute) {
      for (let i = cursor - 1; i >= 0; i--) {
        if (predicate(trail[i].route)) {
          const delta = i - cursor;
          if (target) {
            target.history.go(delta);
          } else {
            cursor = i;
            setTitle(trail[cursor].route);
          }
          return true;
        }
      }
      this.replace(fallbackRoute);
      return false;
    },

    backIfPrevious(targetRoute) {
      if (cursor <= 0) return false;
      const norm = normalizeRoute(targetRoute);
      if (!routesEqual(trail[cursor - 1].route, norm)) return false;
      if (target) {
        target.history.back();
      } else {
        cursor -= 1;
        setTitle(trail[cursor].route);
      }
      return true;
    },

    canGoBack() {
      return cursor > 0;
    },

    getCurrent() {
      return trail[cursor]?.route ?? DEFAULT_GALLERY_ROUTE;
    },

    dispose() {
      if (target && attached) {
        target.removeEventListener('popstate', handlePopState);
        attached = false;
      }
      onPopCb = null;
    },
  };
}
