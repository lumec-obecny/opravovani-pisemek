/* Offline režim: aplikace funguje i bez internetu. */
const CACHE = 'opravovani-v3';
const FILES = ['./', 'index.html', 'css/app.css', 'manifest.webmanifest',
  'js/fontw.js', 'js/layout.js', 'js/scoring.js', 'js/xlsx.js', 'js/db.js', 'js/sheetpdf.js', 'js/ui.js', 'js/sync.js', 'js/scan.js', 'js/app.js', 'js/worker.js', 'js/vision.js',
  'vendor/fflate.js', 'vendor/qrcode.js', 'vendor/jsQR.js', 'vendor/jspdf.umd.min.js',
  'fonts/Sans-Regular.ttf', 'fonts/Sans-Bold.ttf', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-180.png'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// síť má přednost (aby se projevily aktualizace), bez sítě se použije uložená kopie
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then((r) => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('index.html'))));
});
