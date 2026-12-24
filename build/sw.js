importScripts('/staff-push.js');
// The build prepends the list of hashed, same-origin assets for this release.
const PREFIX = 'rasoios-shell-';
const CACHE_VERSION = PREFIX + manifest.version;
const assets = new Set([...manifest.shell, ...manifest.register, ...manifest.staff, ...manifest.onDemand]);
const pending = new Map();

async function loadAsset(path) {
  const cache = await caches.open(CACHE_VERSION);
  const hit = await cache.match(path);
  if (hit) return hit;
  // Reuse the HTTP cache on first install, before the worker controls the page.
  const response = await fetch(path, { cache: 'force-cache' });
  if (!response.ok || response.headers.get('content-type')?.includes('text/html')) {
    throw new Error('Missing application asset ' + path);
  }
  await cache.put(path, response.clone());
  return response;
}

async function asset(path) {
  if (!pending.has(path)) {
    pending.set(path, loadAsset(path).finally(() => pending.delete(path)));
  }
  return (await pending.get(path)).clone();
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_VERSION);
    await Promise.all(manifest.shell.map(asset));
    await cache.add(new Request('/index.html', { cache: 'reload' }));
    // Upgrade existing offline registers before retiring their last usable release.
    const old = (await caches.keys()).filter(key => key.startsWith(PREFIX) && key !== CACHE_VERSION);
    for (const key of old) {
      const previous = await caches.open(key);
      const urls = (await previous.keys()).map(req => new URL(req.url).pathname);
      if (urls.some(url => url.startsWith('/assets/PosBillingPage-'))) {
        await warm(urls.some(url => url.startsWith('/assets/InventoryPage-')) ? [...manifest.register, ...manifest.staff] : manifest.register);
        break;
      }
    }
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(PREFIX) && key !== CACHE_VERSION)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

// Warm staff screens only on signed-in devices. Limit concurrent background requests.
async function warm(files) {
  for (let i = 0; i < files.length; i += 2) {
    await Promise.all(files.slice(i, i + 2).map(asset));
  }
}

self.addEventListener('message', event => {
  if (event.data?.type !== 'cache-workspace') return;
  const files = event.data.registerOnly ? manifest.register : [...manifest.register, ...manifest.staff];
  event.waitUntil(warm(files).catch(() => {})); // Retry on the next online event.
});

self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin ||
      url.pathname.startsWith('/downloads/') || url.pathname.startsWith('/api/') || url.pathname.startsWith('/ws')) return;

  if (request.mode === 'navigate') {
    // Keep navigation URLs (including QR credentials) out of Cache Storage.
    event.respondWith(fetch(request).catch(async () =>
      (await caches.match('/index.html', { cacheName: CACHE_VERSION })) || Response.error()));
  } else if (assets.has(url.pathname) && !url.search) {
    event.respondWith(asset(url.pathname).catch(() => fetch(request)));
  }
});
