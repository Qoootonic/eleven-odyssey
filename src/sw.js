// 一度開けばオフラインでも遊べるようにする。__VERSION__ と __FILES__ はビルド時に入る
const CACHE = 'eleven-odyssey-__VERSION__';
const FILES = __FILES__;
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys()
  .then((ks) => Promise.all(ks.filter((k) => k.startsWith('eleven-odyssey-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  // 画面そのものは新しい版を優先し、つながらない時だけ保存分を使う
  if (e.request.mode === 'navigate') e.respondWith(fetch(e.request).catch(() => caches.match('./', { ignoreVary: true })));
  else e.respondWith(caches.match(e.request, { ignoreVary: true }).then((r) => r ?? fetch(e.request)));
});
