// 나나쿠폰 서비스 워커: 앱 파일을 저장해 두고 오프라인에서도 열리게 한다.
// 구글 로그인·Firebase 요청은 건드리지 않는다(같은 출처 GET만 처리).
const CACHE = 'nanacoupon-v1';

self.addEventListener('install', () => {
  // 새 버전은 기다렸다가 앱을 다시 열 때 적용한다(skipWaiting 안 함)
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.includes('/__/')) return; // Firebase 로그인 보조 경로

  if (req.mode === 'navigate') {
    // 화면은 네트워크 우선, 안 되면 저장해 둔 것
    event.respondWith(
      fetch(req).then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy));
        return res;
      }).catch(() => caches.match(req).then((r) => r || caches.match(new URL('./', self.location).href))),
    );
    return;
  }
  // 해시가 붙은 정적 파일은 저장본 우선
  event.respondWith(
    caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
      return res;
    })),
  );
});
