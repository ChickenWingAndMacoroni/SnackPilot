// Offline-Cache: App startet sofort aus dem Speicher, Updates werden im Hintergrund geladen.
var CACHE = 'kiosk-v5';
var FILES = ['./', 'index.html', 'styles.css', 'app.js', 'manifest.json', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
  'images/duplo.jpg', 'images/kinder-riegel.jpg', 'images/kinder-bueno.jpg', 'images/hanuta.jpg', 'images/zuckerwaffeln.jpg',
  'images/ja-schoko-drink.jpg', 'images/aqua-mia-classic.jpg', 'images/aqua-mia-medium.jpg', 'images/aqua-mia-still.jpg',
  'fonts/outfit-400.woff2', 'fonts/outfit-600.woff2', 'fonts/outfit-800.woff2'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(FILES); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET') return;
  e.respondWith(caches.open(CACHE).then(function (cache) {
    return cache.match(e.request, { ignoreSearch: true }).then(function (hit) {
      var net = fetch(e.request).then(function (res) {
        if (res && res.ok && new URL(e.request.url).origin === self.location.origin) cache.put(e.request, res.clone());
        return res;
      }).catch(function () { return hit; });
      return hit || net;
    });
  }));
});
