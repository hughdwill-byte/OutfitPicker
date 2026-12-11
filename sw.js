// Service worker: caches the app shell for offline use (§3.1). Weather requests go straight to the network;
// the app keeps its own weather cache in IndexedDB.
const VERSION = 'outfitpicker-v2';
const SHELL = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'js/app.js', 'js/db.js', 'js/rules.js', 'js/colour.js', 'js/images.js', 'js/weather.js', 'js/generator.js',
  'js/ui-common.js', 'js/ui-today.js', 'js/ui-wardrobe.js', 'js/ui-profile.js', 'js/ui-settings.js',
  'vendor/dexie.min.js', 'vendor/jszip.min.js',
  'data/rules.json', 'data/occasions.json', 'data/modifiers.json', 'data/palettes.json', 'data/swatches.json', 'data/events.json', 'data/demo-wardrobe.json',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
  ...['tee', 'shirt', 'shirt-short', 'polo', 'knit', 'blazer', 'coat', 'jacket', 'trousers', 'shorts', 'boot', 'sneaker', 'shoe', 'slide', 'belt', 'tie', 'sunglasses', 'hat', 'beanie', 'scarf', 'watch', 'square', 'dress', 'dress-short', 'dress-long', 'skirt-long', 'skirt-short', 'top-sleeveless', 'heel', 'flat', 'handbag', 'clutch', 'earrings', 'necklace', 'ring', 'bracelet'].map((s) => `img/demo/${s}.svg`),
  ...[['master-roll', 4], ['forearm-roll', 4], ['french', 3], ['collar-out', 4], ['cuffed', 3]].flatMap(([k, n]) => Array.from({ length: n }, (_, i) => `img/howto/${k}-${i + 1}.svg`)),
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// Same-origin GETs: serve from cache, refresh the cache in the background (stale-while-revalidate),
// so a new version on GitHub Pages arrives on the next launch.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(caches.open(VERSION).then(async (c) => {
    const hit = await c.match(e.request, { ignoreSearch: true });
    const net = fetch(e.request).then((r) => { if (r.ok) c.put(e.request, r.clone()); return r; }).catch(() => hit);
    return hit || net;
  }));
});
