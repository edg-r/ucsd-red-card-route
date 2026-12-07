const CACHE = "rcr-v11", TILES = "rcr-tiles";
const LEAF = "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.";
const SHELL = ["./", "index.html", "style.css", "app.js", "route.json", "manifest.webmanifest", "icons/icon-180.png",
  ...["barlow-latin-500", "barlow-latin-700", "barlow-condensed-latin-700", "barlow-latin-ext-500", "barlow-latin-ext-700", "barlow-condensed-latin-ext-700"].map(f => `fonts/${f}-normal.woff2`),
  LEAF + "js", LEAF + "css"];

self.addEventListener("install", e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(caches.keys()
  .then(ks => Promise.all(ks.filter(k => k !== CACHE && k !== TILES).map(k => caches.delete(k)))).then(() => self.clients.claim())));

/* Serve from cache at once, refresh in the background. Map tiles are kept only after you have viewed them. */
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  const tile = url.hostname === "tile.openstreetmap.org";
  if (e.request.method !== "GET" || !(tile || url.origin === location.origin || url.hostname === "cdnjs.cloudflare.com")) return;
  e.respondWith(caches.open(tile ? TILES : CACHE).then(async cache => {
    const hit = await cache.match(e.request, {ignoreSearch: url.origin === location.origin});
    if (hit && tile) return hit;
    const net = fetch(e.request).then(res => { if (res.ok) cache.put(e.request, res.clone()); return res; });
    if (hit) { e.waitUntil(net.catch(() => {})); return hit; }
    return net;
  }));
});
