/* Roch Island service worker: fast launches + friendly offline screen.
   - Bump VERSION whenever the precached shell changes.
   - HTML/navigations: network-first, so new releases show up right away.
   - Static assets (js, css, fonts, icons, emoji, audio): stale-while-revalidate.
   - NEVER touches socket.io traffic (/socket.io/), API/server routes (/healthz, /health, /qr/, /geo.json, /api/),
     non-GET requests, or other origins. Those always go straight to the network. */
const VERSION = 'v5';
const CACHE = 'roch-island-' + VERSION;
const OFFLINE = '/offline.html';
const SHELL = [
  '/', '/index.html', OFFLINE, '/manifest.webmanifest',
  '/style.css', '/app.js', '/pwa.js', '/art.js', '/waves.js', '/howto.js', '/audio.js',
  '/audio-map.js', '/idle-alert.js', '/sidebox.js', '/feedback.js', '/emoji.js', '/seat-colors.js', '/favicon.svg', '/og-card.png',
  '/fonts/inter-latin-wght-normal.woff2', '/fonts/inter-latin-ext-wght-normal.woff2',
  '/icons/icon-192.png', '/icons/icon-512.png', '/icons/icon-maskable-512.png', '/icons/apple-touch-icon.png',
];
const STATIC_RE = /\.(?:js|css|woff2?|png|svg|webp|jpg|mp3|ogg|webmanifest)$/;
const NEVER_RE = /^\/(?:socket\.io|healthz|health|qr|geo\.json|api)(?:\/|$|\?)/;

self.addEventListener('install', (event) => {
  // Don't skipWaiting here: a new version waits until the player taps "refresh" (or closes the app).
  event.waitUntil(caches.open(CACHE).then((cache) => Promise.all(SHELL.map((u) =>
    fetch(u, { cache: 'reload' }).then((r) => (r.ok ? cache.put(u, r) : null)).catch(() => null)))));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('roch-island-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('message', (event) => {
  if (event.data === 'skip-waiting') self.skipWaiting();
});

async function networkFirst(request) {
  const cache = await caches.open(CACHE);
  try {
    const fresh = await fetch(request, { cache: 'no-store' });
    // Only cache the plain page; invite links /r/CODE serve the same page, keep them under '/'.
    if (fresh.ok && !fresh.redirected) cache.put(new URL(request.url).pathname === '/' || request.url.endsWith('/index.html') ? request : '/', fresh.clone());
    return fresh;
  } catch (err) {
    // No connection: show the friendly offline screen (the cached game can't be played without the server anyway).
    return (await cache.match(OFFLINE)) || (await cache.match(request, { ignoreSearch: true })) || (await cache.match('/')) || Response.error();
  }
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request);
  const fetching = fetch(request).then((fresh) => { if (fresh && fresh.ok) cache.put(request, fresh.clone()); return fresh; }).catch(() => null);
  if (cached) { fetching; return cached; }
  const fresh = await fetching;
  return fresh || Response.error();
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (NEVER_RE.test(url.pathname) || url.pathname.startsWith('/socket.io')) return;
  if (request.headers.has('range')) return; // media range requests: let the browser handle them

  if (request.mode === 'navigate') {
    if (url.pathname === '/' || url.pathname === '/index.html' || /^\/r\/[A-Za-z]{4}\/?$/.test(url.pathname)) event.respondWith(networkFirst(request));
    return;
  }
  if (STATIC_RE.test(url.pathname)) event.respondWith(staleWhileRevalidate(request));
});
