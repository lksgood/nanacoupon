// 새 버전 확인과 바로 업데이트. 배포할 때 vite.config.js가 만든 version.json을 지금 버전과 비교한다.
// 서비스 워커의 updatefound는 sw.js가 바뀔 때만 오므로 앱만 바뀐 배포를 알 수 없다.
export const CHECK_EVERY_MS = 30 * 60 * 1000; // 앱을 계속 켜 두었을 때 확인하는 간격

export function isNewer(next, current) {
  const parse = (v) => (/^\d+\.\d+\.\d+$/.test(String(v)) ? String(v).split('.').map(Number) : null);
  const [a, b] = [parse(next), parse(current)];
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}

// 새 버전이 있으면 그 번호, 없거나 확인하지 못하면 null
export async function findUpdate(url, current, get = fetch) {
  try {
    const res = await get(url, { cache: 'no-store' });
    if (!res.ok) return null;
    const { version } = await res.json();
    return isNewer(version, current) ? version : null;
  } catch { return null; }
}

// 기다리는 서비스 워커가 있으면 먼저 바꾸고 새로고침한다. 바뀌지 않아도 잠깐만 기다린다.
export async function applyUpdate({ sw = navigator.serviceWorker, reload = () => location.reload(), waitMs = 1500 } = {}) {
  try {
    const reg = await sw?.getRegistration();
    if (reg?.waiting) {
      await new Promise((done) => {
        sw.addEventListener('controllerchange', done, { once: true });
        setTimeout(done, waitMs);
        reg.waiting.postMessage('skip-waiting');
      });
    }
  } catch { /* 새로고침만 해도 새 화면이 열린다 */ }
  reload();
}
