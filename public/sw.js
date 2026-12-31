// sw.js — PLAN DESK 서비스 워커: 항상 네트워크 우선(최신 버전 보장), 아이콘만 가볍게 캐시
const CACHE = 'plan-desk-icons-v1.1.0';
const ICON_RE = /\/icons\/(icon|favicon)/;

self.addEventListener('install', (event) => { self.skipWaiting(); });

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (ICON_RE.test(url.pathname)) {
    event.respondWith((async () => {
      const cached = await caches.match(req);
      if (cached) return cached;
      const res = await fetch(req);
      if (res && res.ok) { const c = await caches.open(CACHE); c.put(req, res.clone()); }
      return res;
    })());
    return;
  }
  // 그 외(HTML·JS·CSS·API)는 항상 네트워크에서 최신으로
  event.respondWith(fetch(req));
});
