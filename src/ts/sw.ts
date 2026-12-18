import { clientsClaim } from 'workbox-core';
import type { WorkboxPlugin } from 'workbox-core/types.js';
import { PrecacheController, PrecacheRoute, cleanupOutdatedCaches } from 'workbox-precaching';
import type { PrecacheEntry } from 'workbox-precaching/_types.js';
import { registerRoute } from 'workbox-routing';
import { CacheFirst, NetworkFirst } from 'workbox-strategies';

declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: Array<PrecacheEntry | string>;
};

let coepCredentialless = false;

function addCoiHeaders(response: Response): Response {
  if (response.status === 0 || response.type === 'opaque' || response.type === 'opaqueredirect') {
    return response;
  }
  const headers = new Headers(response.headers);
  headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  headers.set(
    'Cross-Origin-Embedder-Policy',
    coepCredentialless ? 'credentialless' : 'require-corp',
  );
  if (!coepCredentialless) {
    headers.set('Cross-Origin-Resource-Policy', 'cross-origin');
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

const coiPlugin: WorkboxPlugin = {
  handlerWillRespond: async ({ response }) => addCoiHeaders(response),
};

const precacheController = new PrecacheController({
  plugins: [coiPlugin],
});

precacheController.addToCacheList(self.__WB_MANIFEST || []);

registerRoute(
  new PrecacheRoute(precacheController, {
    directoryIndex: 'index.html',
    cleanURLs: true,
    ignoreURLParametersMatching: [/.*/],
  }),
);

// Runtime cache for heavy static codecs/profiles/WASM payloads loaded on demand.
registerRoute(
  ({ request, url }) =>
    request.method === 'GET' &&
    url.origin === self.location.origin &&
    (/\/vendor\/(luts|dcp|heif|libraw|mediabunny)\//.test(url.pathname) || /\.wasm$/i.test(url.pathname)),
  new CacheFirst({
    cacheName: 'cs-runtime-media-v1',
    plugins: [coiPlugin],
  }),
);

// NetworkFirst fallback for any remaining same-origin GET requests so un-precached shell assets get COI headers and work offline after visit.
registerRoute(
  ({ request, url }) => request.method === 'GET' && url.origin === self.location.origin,
  new NetworkFirst({
    cacheName: 'cs-runtime-shell-v1',
    plugins: [coiPlugin],
  }),
);

cleanupOutdatedCaches();
clientsClaim();

self.addEventListener('install', (event) => {
  void self.skipWaiting();
  precacheController.install(event);
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    Promise.resolve(precacheController.activate(event))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  const data = event.data as { type?: string; value?: unknown } | undefined;
  if (!data?.type) return;
  if (data.type === 'SKIP_WAITING') {
    void self.skipWaiting();
  } else if (data.type === 'coepCredentialless') {
    coepCredentialless = Boolean(data.value);
  } else if (data.type === 'deregister') {
    event.waitUntil(
      self.registration
        .unregister()
        .then(() => self.clients.matchAll({ includeUncontrolled: true, type: 'window' }))
        .then((clients) => Promise.all(clients.map((c) => c.navigate(c.url)))),
    );
  }
});
