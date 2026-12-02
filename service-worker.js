/* =========================================================
   service-worker.js - PWA Offline App Shell & Runtime Cache
   ========================================================= */

const CACHE_VERSION = 'v2.8.6';
const CACHE_NAME = 'autoparts-pos-' + CACHE_VERSION;
const RUNTIME_CACHE = 'autoparts-runtime-' + CACHE_VERSION;

const APP_SHELL = [
  '/',
  '/index.html',
  '/manifest.json',
  '/favicon.ico',

  // Partials
  '/partials/login.html',
  '/partials/sidebar.html',
  '/partials/topbar.html',
  '/partials/overlays.html',
  '/partials/date-picker.html',

  // CSS Bundled & Core
  '/css/app-combined.css',
  '/css/base.css',
  '/css/components.css',
  '/css/checkout.css',
  '/css/grn.css',
  '/css/pos.css',
  '/css/dashboard.css',
  '/css/shift.css',
  '/css/returns.css',
  '/css/print-thermal.css',
  '/css/profile.css',
  '/css/shops.css',
  '/css/lock.css',
  '/css/permissions.css',
  '/css/autoparts.css',
  '/css/offline.css',
  '/css/pwa.css',
  '/css/date-picker.css',
  '/css/reports.css',
  '/css/inventory.css',
  '/css/customers.css',
  '/css/lowstock.css',
  '/css/mobile-system.css',
  '/css/barcode-scanner.css',
  '/css/payables.css',
  '/css/interchange.css',
  '/css/scrap.css',

  // JS Core & Hardware
  '/js/bcrypt.min.js',
  '/js/config.js',
  '/js/helpers.js',
  '/js/security.js',
  '/js/offline.js',
  '/js/firebase.js',
  '/js/seed.js',
  '/js/db-service.js',
  '/js/backup-service.js',
  '/js/shift.js',
  '/js/auth.js',
  '/js/date-picker.js',
  '/js/router.js',
  '/js/app.js',
  '/js/database-audit.js',
  '/js/security-test.js',
  '/js/loader.js',
  '/js/jsbarcode.min.js',
  '/js/zxing.min.js',
  '/js/printer.js',
  '/js/barcode-scanner.js',

  // JS Pages
  '/js/pages/credit.js',
  '/js/pages/dashboard.js',
  '/js/pages/billing.js',
  '/js/pages/pos.js',
  '/js/pages/inventory.js',
  '/js/pages/customers.js',
  '/js/pages/lowstock.js',
  '/js/pages/grn.js',
  '/js/pages/payables.js',
  '/js/pages/labels.js',
  '/js/pages/returns.js',
  '/js/pages/shifts.js',
  '/js/pages/reports.js',
  '/js/pages/shops.js',
  '/js/pages/settings.js',
  '/js/pages/serial-search.js',
  '/js/pages/profile.js',
  '/js/pages/interchange.js',
  '/js/pages/scrap.js',

  // Icons
  '/icons/icon-16x16.png',
  '/icons/icon-32x32.png',
  '/icons/icon-72x72.png',
  '/icons/icon-96x96.png',
  '/icons/icon-128x128.png',
  '/icons/icon-144x144.png',
  '/icons/icon-152x152.png',
  '/icons/icon-180x180.png',
  '/icons/icon-192x192.png',
  '/icons/icon-384x384.png',
  '/icons/icon-512x512.png',
  '/icons/shortcut-billing.png',
  '/icons/shortcut-inventory.png',

  // Fonts
  'https://fonts.googleapis.com/css2?family=Noto+Sans+Sinhala:wght@400;500;600;700&family=Inter:wght@400;500;600;700&display=swap'
];

// ============ INSTALL ============
self.addEventListener('install', event => {
  console.log('📦 Service Worker: installing cache', CACHE_NAME);
  event.waitUntil(
    caches.open(CACHE_NAME).then(async cache => {
      console.log('📦 Caching app shell assets');
      for (const url of APP_SHELL) {
        try {
          await cache.add(new Request(url, { credentials: 'same-origin', cache: 'reload' }));
        } catch (err) {
          // Attempt relative path fallback if absolute root fails
          try {
            const relUrl = url.startsWith('/') ? url.slice(1) : url;
            await cache.add(new Request(relUrl, { cache: 'reload' }));
          } catch (e2) {
            console.warn('Cache item skipped:', url, err.message);
          }
        }
      }
    }).then(() => {
      console.log('✅ App shell cached');
      return self.skipWaiting();
    })
  );
});

// ============ ACTIVATE ============
self.addEventListener('activate', event => {
  console.log('🚀 Service Worker: activating...');
  event.waitUntil(
    caches.keys().then(keys => {
      return Promise.all(
        keys
          .filter(key => key !== CACHE_NAME && key !== RUNTIME_CACHE)
          .map(key => {
            console.log('🗑️ Deleting old cache:', key);
            return caches.delete(key);
          })
      );
    }).then(() => self.clients.claim())
  );
});

// ============ FETCH ============
self.addEventListener('fetch', event => {
  const req = event.request;
  const rawUrl = req.url || '';

  // ⭐ Skip non-http(s) requests (chrome-extension://, moz-extension://, safari-extension://, etc.)
  if (!rawUrl.startsWith('http://') && !rawUrl.startsWith('https://')) {
    return; // Let browser handle normally
  }

  // Also skip requests from browser extensions
  if (rawUrl.startsWith('chrome-extension://') || 
      rawUrl.startsWith('moz-extension://') ||
      rawUrl.startsWith('safari-extension://')) {
    return;
  }

  let url;
  try {
    url = new URL(rawUrl);
  } catch (_) {
    return;
  }

  // Skip non-GET requests, service-worker script itself, and cloud backends
  if (req.method !== 'GET' ||
      url.pathname === '/service-worker.js' ||
      url.hostname.includes('firebase') ||
      url.hostname.includes('firestore') ||
      url.hostname.includes('googleapis') ||
      url.hostname.includes('google-analytics') ||
      url.hostname.includes('googletagmanager')) {
    return;
  }

  // Safe helper to cache responses without throwing on unsupported schemes
  const safePut = (request, response) => {
    if (!request.url.startsWith('http://') && !request.url.startsWith('https://')) return;
    caches.open(RUNTIME_CACHE).then(cache => {
      cache.put(request, response).catch(err => {
        console.warn('Cache put notice:', err.message);
      });
    }).catch(() => {});
  };

  const networkErrorResponse = () => (
    typeof Response.error === 'function'
      ? Response.error()
      : new Response('', { status: 503, statusText: 'Service Unavailable' })
  );

  // Network-first for HTML document navigation (always get fresh version if online)
  if (req.destination === 'document' || req.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const response = await fetch(req, { cache: 'no-cache' });
        if (response && response.status === 200) {
          safePut(req, response.clone());
        }
        if (response) return response;
      } catch (_) {}

      const fallback =
        (await caches.match(req)) ||
        (await caches.match('/index.html')) ||
        (await caches.match('index.html')) ||
        (await caches.match('/'));
      return fallback || new Response('Offline', {
        status: 503,
        statusText: 'Service Unavailable',
        headers: { 'Content-Type': 'text/plain; charset=utf-8' }
      });
    })());
    return;
  }

  // Scripts and stylesheets: Network-first if version query exists (?v=, ?ts=, ?_t=), otherwise stale-while-revalidate
  if (req.destination === 'script' || req.destination === 'style' || url.pathname.endsWith('.js') || url.pathname.endsWith('.css')) {
    const hasVersionQuery = url.searchParams.has('v') || url.searchParams.has('ts') || url.searchParams.has('_t') || url.searchParams.has('_chk');

    if (hasVersionQuery) {
      event.respondWith((async () => {
        try {
          const response = await fetch(req);
          if (response && response.status === 200) {
            safePut(req, response.clone());
          }
          if (response) return response;
        } catch (_) {}

        const cached =
          (await caches.match(req)) ||
          (await caches.match(req, { ignoreSearch: true }));
        return cached || networkErrorResponse();
      })());
      return;
    }

    event.respondWith((async () => {
      const cached = await caches.match(req);
      const fetchPromise = fetch(req)
        .then(response => {
          if (response && response.status === 200) {
            safePut(req, response.clone());
          }
          return response;
        })
        .catch(() => null);

      if (cached) return cached;
      const netRes = await fetchPromise;
      return netRes || (await caches.match(req, { ignoreSearch: true })) || networkErrorResponse();
    })());
    return;
  }

  // Cache-first for other static assets (images, icons, fonts)
  event.respondWith((async () => {
    const cached = await caches.match(req, { ignoreSearch: true });
    if (cached) return cached;

    try {
      const response = await fetch(req);
      if (response && response.status === 200 && response.type !== 'opaque') {
        safePut(req, response.clone());
      }
      return response || networkErrorResponse();
    } catch (err) {
      console.warn('Fetch failed for:', req.url, err.message);
      return networkErrorResponse();
    }
  })());
});

// ============ MESSAGE (for skipWaiting) ============
self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});
