// Network first, so every update reaches the phone. The cache is only a fallback.
const CACHE = "talkinghead-v1";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  const ours = url.origin === self.location.origin && !url.pathname.startsWith("/api/");
  if (req.method !== "GET" || !(ours || url.hostname === "cdn.jsdelivr.net")) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await fetch(req);
      if (res.status === 200) cache.put(req, res.clone()).catch(() => {});
      return res;
    } catch (err) {
      const hit = await cache.match(req);
      if (hit) return hit;
      throw err;
    }
  })());
});
