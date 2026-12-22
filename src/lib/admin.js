// 앱 관리자인지 기억해 둔다. 관리자 전용 항목을 보일지 정하는 데만 쓰고, 진짜 권한은 firestore.rules의 isAdmin()이 막는다.
// 서버 읽기를 아끼려고 30일에 한 번만 묻는다.
import { getSetting, setSetting } from './db.js';

export const ADMIN_CHECK_MS = 30 * 24 * 60 * 60 * 1000;
const key = (uid) => `admin:${uid}`;

export const rememberedAdmin = async (uid) => (await getSetting(key(uid), null))?.yes === true;

// ask(uid): 서버에 묻는다. true/false를 돌려주고, 확인하지 못하면 오류를 낸다. 그때는 기억한 값을 그대로 쓴다.
// recheck=true면 관리자가 아니라고 기억한 계정도 다시 묻는다(설정의 '지금 동기화').
export async function refreshAdmin(uid, ask, { recheck = false, now = Date.now() } = {}) {
  const saved = await getSetting(key(uid), null);
  const fresh = saved && Math.abs(now - saved.at) < ADMIN_CHECK_MS;
  if (fresh && (saved.yes || !recheck)) return saved.yes;
  try {
    const yes = (await ask(uid)) === true;
    await setSetting(key(uid), { yes, at: now });
    return yes;
  } catch (e) {
    console.warn('admin check', e);
    return saved?.yes === true;
  }
}
