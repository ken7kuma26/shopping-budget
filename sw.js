// 保存済みの画面をすぐ表示し、裏で新しい版を取りに行く。
// 更新した内容は、次にアプリを開いたときに反映される。
const PREFIX = 'shopping-budget-';
const CACHE = PREFIX + 'v7';
const FILES = ['./', 'ensoku.html', 'voice.js', 'furigana.js', 'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
  // 値札の読み取りに使う小さなファイル。大きなデータは初めて使うときに ocr/worker.js が保存する
  'ocr/price-tag.js', 'ocr/worker.js', 'ocr/chars.json', 'ocr/ort.wasm.min.mjs', 'ocr/ort-wasm-simd-threaded.mjs'];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE)
      .then(cache => cache.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith(PREFIX) && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const { request } = event;
  const home = new URL('./', self.registration.scope).href;
  const url = request.url.split(/[?#]/)[0];
  const key = url === home + 'index.html' ? home : url;
  if (request.method !== 'GET' || !FILES.some(f => new URL(f, home).href === key)) return;

  const refresh = caches.open(CACHE).then(async cache => {
    const response = await fetch(key, { cache: 'no-cache' });
    if (response.ok) await cache.put(key, response.clone());
    return response;
  });
  event.waitUntil(refresh.catch(() => {}));
  event.respondWith(caches.match(key).then(cached => cached || refresh));
});
