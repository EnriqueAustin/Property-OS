/*
 * PropertyOS service worker (front desk / housekeeping PWA).
 *
 * Deliberately minimal:
 *  - Precaches a small set of static assets and an offline fallback page.
 *  - Serves static assets cache-first.
 *  - NEVER caches API calls or any non-GET request — booking/payment data must
 *    always come from the network. Navigations fall back to the offline page
 *    only when the network is unavailable.
 */

const CACHE_VERSION = 'propertyos-static-v1';
const OFFLINE_URL = '/offline.html';

const PRECACHE_URLS = [
  OFFLINE_URL,
  '/manifest.webmanifest',
  '/icons/icon.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_VERSION)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k))),
      )
      .then(() => self.clients.claim()),
  );
});

// Decide whether a request is an API call we must never cache.
function isApiRequest(url) {
  return (
    url.pathname.startsWith('/api/') ||
    url.hostname !== self.location.hostname // cross-origin (e.g. the API host)
  );
}

self.addEventListener('fetch', (event) => {
  const { request } = event;

  // Only ever handle GETs; let the browser do POST/PATCH/etc. untouched.
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Never intercept or cache API traffic.
  if (isApiRequest(url)) return;

  // Page navigations: network-first, fall back to the offline page.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(() => caches.match(OFFLINE_URL).then((r) => r || Response.error())),
    );
    return;
  }

  // Same-origin static assets: cache-first, then network (and cache the result).
  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request)
        .then((response) => {
          if (response && response.status === 200 && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE_VERSION).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => cached);
    }),
  );
});
