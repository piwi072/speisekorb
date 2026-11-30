const CACHE_NAME = 'speisekorb-v3.3';
const MAX_CACHE_ENTRIES = 80;
const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png',
  './apple-touch-icon.png',
];

async function trimCache(cacheName, maxItems) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  if (keys.length > maxItems) {
    await Promise.all(keys.slice(0, keys.length - maxItems).map((k) => cache.delete(k)));
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_ASSETS)));
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
    return;
  }
  if (event.data && event.data.type === 'SHOW_NOTIFICATION') {
    const { title, body, tag, url } = event.data;
    if (title) {
      event.waitUntil(
        self.registration.showNotification(title, {
          body: body || '',
          icon: './icon-192.png',
          badge: './icon-192.png',
          tag: tag || 'speisekorb-alert',
          data: { url: url || './?tab=shopping' },
        })
      );
    }
  }
});

// Web Push Event (works on iOS Home-Screen PWA & Android Chrome even when app is closed)
self.addEventListener('push', (event) => {
  let payload = {
    title: 'Speisekorb',
    body: 'Neues Update in eurem Haushalt',
    tag: `speisekorb-push-${Date.now()}`,
    url: './?tab=shopping',
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      if (parsed && typeof parsed === 'object') {
        payload = { ...payload, ...parsed };
      }
    } catch {
      try {
        payload.body = event.data.text() || payload.body;
      } catch {
        // Keep fallback payload so iOS always receives a visible notification
      }
    }
  }

  const iconUrl = new URL('./icon-192.png', self.registration.scope).href;

  event.waitUntil(
    self.registration.showNotification(payload.title || 'Speisekorb', {
      body: payload.body || 'Neues Update in eurem Haushalt',
      icon: iconUrl,
      badge: iconUrl,
      tag: payload.tag || `speisekorb-push-${Date.now()}`,
      renotify: true,
      data: { url: payload.url || './?tab=shopping' },
    })
  );
});

// Tapping a notification focuses the open app or opens directly on the target tab
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || './?tab=shopping';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Network-first for HTML navigation so phones always get fresh app shells when online
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put('./index.html', copy));
          return response;
        })
        .catch(() => caches.match('./index.html'))
    );
    return;
  }

  // Stale-while-revalidate with bounded cache pruning for static assets & images
  event.respondWith(
    caches.match(request).then((cached) => {
      const fetchPromise = fetch(request)
        .then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200) {
            const copy = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => {
              cache.put(request, copy).then(() => trimCache(CACHE_NAME, MAX_CACHE_ENTRIES));
            });
          }
          return networkResponse;
        })
        .catch(() => cached);
      return cached || fetchPromise;
    })
  );
});
