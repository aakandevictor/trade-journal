const CACHE_NAME = 'my-trade-journal-v1';
const OFFLINE_URL = new URL('offline.html', self.registration.scope).href;
const APP_URL = new URL('./', self.registration.scope).href;
const STATIC_URLS = [
  OFFLINE_URL,
  new URL('manifest.json', self.registration.scope).href,
  new URL('style.css', self.registration.scope).href,
  new URL('app.js', self.registration.scope).href
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(STATIC_URLS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys
        .filter(key => key.startsWith('my-trade-journal-') && key !== CACHE_NAME)
        .map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (
    request.method !== 'GET' ||
    url.origin !== self.location.origin ||
    url.href.includes('share=') ||
    request.destination === 'image' ||
    url.pathname.startsWith('/storage/') ||
    url.pathname.startsWith('/rest/') ||
    url.pathname.startsWith('/auth/') ||
    url.pathname.startsWith('/functions/')
  ) {
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        if (response.ok && !url.searchParams.has('share')) {
          const cache = await caches.open(CACHE_NAME);
          await cache.put(APP_URL, response.clone());
        }
        return response;
      } catch {
        const offline = await caches.match(OFFLINE_URL);
        if (offline) return offline;
        return new Response('You are offline. Connect to the internet and reload.', {
          status: 503,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' }
        });
      }
    })());
    return;
  }

  if (STATIC_URLS.includes(url.href)) {
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        if (response.ok) {
          const cache = await caches.open(CACHE_NAME);
          await cache.put(request, response.clone());
        }
        return response;
      } catch {
        const cached = await caches.match(request);
        if (cached) return cached;
        throw new Error('Offline and no cached response is available for this resource.');
      }
    })());
  }
});
