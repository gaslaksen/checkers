// Offline support: keep a copy of the game so it opens with no connection.
// Network first, so a published update is picked up as soon as it's available.
// Every file is checked with the server rather than taken from the browser's
// own cache, which would otherwise keep serving the old one for a while
// (the site says files may be kept ten minutes).

const CACHE = 'super-checkers-v23';
const FILES = [
  './',
  'index.html',
  'style.css',
  'game.js',
  'bot.js',
  'net.js',
  'platform.js',
  'store.js',
  'ads.js',
  'shop.js',
  'admob.js',
  'sound.js',
  'main.js',
  'review-worker.js',
  'vendor/peerjs.min.js',
  'manifest.json',
  'icon-192.png',
  'icon-512.png',
  'apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  const fresh = FILES.map((file) => new Request(file, { cache: 'reload' }));
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(fresh)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  // Only our own files; the matchmaking service needs the real network.
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;

  // A page load can't be given options, so it's fetched again by address.
  const checked = request.mode === 'navigate'
    ? fetch(request.url, { cache: 'no-cache' })
    : fetch(request, { cache: 'no-cache' });
  event.respondWith(
    checked
      .then((response) => {
        const copy = response.clone();
        caches.open(CACHE).then((cache) => cache.put(request, copy));
        return response;
      })
      .catch(() => caches.match(request).then((hit) => hit || caches.match('index.html')))
  );
});
