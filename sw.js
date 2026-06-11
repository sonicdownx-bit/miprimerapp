const CACHE_NAME = 'tareas-cache-v4';
const urlsToCache = [
  './',
  './index.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png'
];

// Install Event - Pre-cache critical files
self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => {
        console.log('[Service Worker] Pre-caching critical assets');
        return cache.addAll(urlsToCache);
      })
      .then(() => self.skipWaiting())
  );
});

// Activate Event - Clean up old caches immediately
self.addEventListener('activate', event => {
  const cacheWhitelist = [CACHE_NAME];
  event.waitUntil(
    caches.keys().then(cacheNames => {
      return Promise.all(
        cacheNames.map(cacheName => {
          if (cacheWhitelist.indexOf(cacheName) === -1) {
            console.log('[Service Worker] Deleting old cache:', cacheName);
            return caches.delete(cacheName);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

// Fetch Event - Smart Caching Strategy
self.addEventListener('fetch', event => {
  // Ignore non-HTTP/HTTPS requests (like chrome-extension:// etc)
  if (!(event.request.url.startsWith('http:') || event.request.url.startsWith('https:'))) {
    return;
  }

  const url = new URL(event.request.url);

  // Strategy 1: Network-First for Navigation (index.html, root "/")
  // This ensures the user always gets the latest version of the app when online,
  // and falls back to the cache when offline.
  if (event.request.mode === 'navigate' || url.pathname === '/' || url.pathname.endsWith('index.html')) {
    event.respondWith(
      fetch(event.request)
        .then(networkResponse => {
          if (networkResponse && networkResponse.status === 200) {
            const responseToCache = networkResponse.clone();
            caches.open(CACHE_NAME).then(cache => {
              cache.put(event.request, responseToCache);
            });
          }
          return networkResponse;
        })
        .catch(() => {
          // If network fails (offline), return from cache
          return caches.match(event.request);
        })
    );
    return;
  }

  // Strategy 2: Cache-First for static assets and CDN libraries
  // This makes assets and libraries load instantly after the first fetch.
  event.respondWith(
    caches.match(event.request)
      .then(cachedResponse => {
        if (cachedResponse) {
          // Return from cache, but update cache in the background if it's a CDN asset (Stale-While-Revalidate style)
          if (url.hostname.includes('tailwindcss.com') || url.hostname.includes('cloudflare.com') || url.hostname.includes('googleapis.com')) {
            fetch(event.request).then(networkResponse => {
              if (networkResponse && networkResponse.status === 200) {
                caches.open(CACHE_NAME).then(cache => {
                  cache.put(event.request, networkResponse);
                });
              }
            }).catch(() => {/* Ignore bg fetch errors */});
          }
          return cachedResponse;
        }

        // Fetch from network if not in cache
        return fetch(event.request).then(networkResponse => {
          // Check if response is valid for caching
          if (!networkResponse || networkResponse.status !== 200) {
            return networkResponse;
          }

          // Dynamic cache: cache CDN assets and local static files
          const isStaticAsset = urlsToCache.some(path => url.pathname.endsWith(path.replace('./', '')));
          const isCDN = url.hostname.includes('tailwindcss.com') || url.hostname.includes('cloudflare.com') || url.hostname.includes('googleapis.com') || url.hostname.includes('gstatic.com');

          if (isStaticAsset || isCDN) {
            const responseToCache = networkResponse.clone();
            caches.open(CACHE_NAME).then(cache => {
              cache.put(event.request, responseToCache);
            });
          }

          return networkResponse;
        }).catch(err => {
          console.error('[Service Worker] Fetch failed:', err);
          // Return empty or fallback response for assets if offline
          return new Response('', { status: 408, statusText: 'Network timeout' });
        });
      })
  );
});
