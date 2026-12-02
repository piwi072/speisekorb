const CACHE_NAME = 'speisekorb-v3.7';
const MAX_CACHE_ENTRIES = 80;
const NAVIGATE_TIMEOUT_MS = 800;
const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png',
  './apple-touch-icon.png',
];

const CORE_ASSET_PATHS = new Set(
  CORE_ASSETS.map((p) => new URL(p, self.location.href).pathname)
);

async function trimCache(cacheName, maxItems) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  if (keys.length <= maxItems) return;
  const evictable = keys.filter((req) => {
    try {
      return !CORE_ASSET_PATHS.has(new URL(req.url).pathname);
    } catch {
      return true;
    }
  });
  const toDeleteCount = keys.length - maxItems;
  if (toDeleteCount > 0 && evictable.length > 0) {
    await Promise.all(evictable.slice(0, toDeleteCount).map((k) => cache.delete(k)));
  }
}

function sanitizeNotificationUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return './?tab=shopping';
  const trimmed = rawUrl.trim();
  if (trimmed.startsWith('./') && !trimmed.includes('://') && !trimmed.startsWith('.//')) {
    return trimmed.slice(0, 120);
  }
  return './?tab=shopping';
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_ASSETS))
  );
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
          data: { url: sanitizeNotificationUrl(url) },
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
      renotify: false,
      data: { url: sanitizeNotificationUrl(payload.url) },
    })
  );
});

// Tapping a notification focuses the open app and switches directly to the target tab
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = sanitizeNotificationUrl(event.notification.data && event.notification.data.url);

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          try {
            client.postMessage({ type: 'SPEISEKORB_NAVIGATE', url: targetUrl });
          } catch {
            // ignore
          }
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

/**
 * Fast offline-first navigation race:
 * - On good WiFi/4G/5G: network wins in ~150ms -> always fresh app shell.
 * - On flaky supermarket reception (>800ms) or offline: serves cached index.html IMMEDIATELY
 *   while continuing to refresh the cache in the background if the network eventually responds.
 */
async function handleNavigationRequest(event, request) {
  const cached = await caches.match('./index.html');
  const networkPromise = fetch(request)
    .then(async (response) => {
      if (response && response.ok) {
        const cache = await caches.open(CACHE_NAME);
        await cache.put('./index.html', response.clone());
      }
      return response;
    })
    .catch(() => null);

  if (!cached) {
    const fresh = await networkPromise;
    if (fresh) return fresh;
    return new Response('Offline', { status: 503, statusText: 'Offline' });
  }

  // Keep SW alive so background cache update completes even if cached shell won the race
  event.waitUntil(networkPromise);

  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(cached);
      }
    }, NAVIGATE_TIMEOUT_MS);

    networkPromise.then((fresh) => {
      clearTimeout(timer);
      if (!settled) {
        settled = true;
        resolve(fresh || cached);
      }
    });
  });
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(handleNavigationRequest(event, request));
    return;
  }

  // Strictly Cache-First for immutable Vite hashed bundles (/assets/*) & static dish/app images:
  // eliminates redundant network requests per startup on weak 1-bar cellular connections.
  const isImmutableAsset =
    url.pathname.includes('/assets/') || /\.(?:png|jpe?g|webp|svg|ico|woff2?)$/i.test(url.pathname);

  if (isImmutableAsset) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200) {
            const copy = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => {
              cache.put(request, copy).then(() => trimCache(CACHE_NAME, MAX_CACHE_ENTRIES));
            });
          }
          return networkResponse;
        });
      })
    );
    return;
  }

  // Stale-while-revalidate for lightweight mutable root files (e.g. manifest.webmanifest)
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
