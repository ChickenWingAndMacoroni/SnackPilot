// Offline-Cache: Die App startet aus dem Speicher und läuft ohne Internet.
// Updates kommen immer als komplettes Paket (neue CACHE-Version), nie halb.
var CACHE = 'kiosk-v8';
var FILES = ['./', 'index.html', 'styles.css', 'logic.js', 'auth.js', 'fx.js', 'tutorial.js', 'app.js', 'manifest.json', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
  'images/duplo.jpg', 'images/kinder-riegel.jpg', 'images/kinder-bueno.jpg', 'images/hanuta.jpg', 'images/zuckerwaffeln.jpg',
  'images/ja-schoko-drink.jpg', 'images/aqua-mia-classic.jpg', 'images/aqua-mia-medium.jpg', 'images/aqua-mia-still.jpg',
  'fonts/outfit-400.woff2', 'fonts/outfit-600.woff2', 'fonts/outfit-800.woff2'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) {
    // am Browser-Cache vorbei laden, damit alle Dateien sicher zur selben Version gehören
    return c.addAll(FILES.map(function (f) { return new Request(f, { cache: 'reload' }); }));
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET') return;
  if (new URL(e.request.url).origin !== self.location.origin) return; // fremde Server (Foto-Suche) ganz normal
  e.respondWith(caches.open(CACHE).then(function (cache) {
    return cache.match(e.request, { ignoreSearch: true }).then(function (hit) {
      return hit || fetch(e.request).then(function (res) {
        if (res && res.ok) cache.put(e.request, res.clone());
        return res;
      });
    });
  }));
});
