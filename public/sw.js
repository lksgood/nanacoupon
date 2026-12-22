// 나나쿠폰 서비스 워커: 앱 파일을 저장해 두고 오프라인에서도 열리게 한다.
// 구글 로그인·Firebase 요청은 건드리지 않는다(같은 출처 GET만 처리).
const CACHE = 'nanacoupon-v1';
const KEEP = [CACHE, 'nanacoupon-ocr']; // 글자 읽기 파일(src/lib/ocrFiles.js)은 새 버전이 나와도 다시 받지 않게 남긴다

self.addEventListener('install', () => {
  // 새 버전은 기다렸다가 앱을 다시 열 때 적용한다(skipWaiting 안 함)
});

// 앱에서 업데이트 버튼을 누르면 기다리지 않고 바로 바꾼다
self.addEventListener('message', (event) => {
  if (event.data === 'skip-waiting') self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => !KEEP.includes(k)).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.includes('/__/')) return; // Firebase 로그인 보조 경로
  if (url.pathname.endsWith('/version.json')) return; // 새 버전 확인은 늘 서버에 묻는다

  if (req.mode === 'navigate') {
    // 화면은 네트워크 우선, 안 되면 저장해 둔 것.
    // 브라우저가 저장해 둔 화면 파일을 쓰면 배포 직후에 옛 버전이 열린다. 매번 새로 확인한다
    event.respondWith(
      fetch(req, { cache: 'no-cache' }).then((res) => {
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

// ---- 만료 알림 ----
// 서버가 보낸 푸시를 알림으로 띄우고, 누르면 앱을 열어 해당 쿠폰으로 이동한다.
self.addEventListener('push', (event) => {
  let d = {};
  try { const j = event.data ? event.data.json() : {}; d = j.data || j.notification || j; } catch { /* 글자만 온 경우 */ }
  const title = d.title || '나나쿠폰';
  event.waitUntil(self.registration.showNotification(title, {
    body: d.body || '', icon: './icons/icon-192.png', badge: './icons/icon-192.png', tag: 'expiry', data: { couponId: d.couponId || '' },
  }));
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const id = event.notification.data?.couponId || '';
  const url = new URL(id ? `./?coupon=${encodeURIComponent(id)}` : './', self.location).href;
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const c of list) { if ('focus' in c) { c.navigate?.(url); return c.focus(); } }
    return self.clients.openWindow(url);
  }));
});
