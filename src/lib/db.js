import Dexie from 'dexie';

export const db = new Dexie('nanacoupon');
db.version(1).stores({
  coupons: 'id, status, expiryDate, updatedAt, dirty',
  images: 'id, couponId, sha256',
  settings: 'key',
});

export async function getSetting(key, fallback) {
  const row = await db.settings.get(key);
  return row ? row.value : fallback;
}
export async function setSetting(key, value) {
  await db.settings.put({ key, value });
}

// 이 폰의 데이터를 비우거나 새로 올리게 표시할 때마다 오른다. 그때 돌고 있던 동기화는 옛 결과를 더 쓰지 않고 멈춘다.
export let resetCount = 0;

// 이 폰의 쿠폰과 이미지, 동기화 기록을 지운다. 화면 설정(만료 임박 기준, 잠금 등)은 남긴다.
export async function clearLocalData() {
  resetCount++;
  await db.transaction('rw', db.coupons, db.images, db.settings, async () => {
    await db.coupons.clear();
    await db.images.clear();
    const keep = new Set(['threshold', 'showFav', 'showExp', 'expFirst', 'homeOrder', 'lockHash', 'lockSalt', 'lockLen', 'lockDelay', 'screenHud']);
    const keys = await db.settings.toCollection().primaryKeys();
    await db.settings.bulkDelete(keys.filter((k) => !keep.has(k) && !k.startsWith('storageDeletes:')));
  });
}

// 이 폰의 쿠폰이 '모두 지우기'보다 먼저 받은 것인지. erasedAt: 서버에 남은 지운 시각(없으면 null)
// 이 폰이 로그인할 때 이미 있던 표시(eraseSeen)는 그 뒤에 새로 시작한 것이라 지울 까닭이 아니다.
export async function wasErased(uid, erasedAt) {
  return erasedAt !== null && erasedAt !== await getSetting(`eraseSeen:${uid}`, null);
}
export const rememberErase = (uid, erasedAt) => setSetting(`eraseSeen:${uid}`, erasedAt);

// 서버 데이터를 지운 뒤 다시 로그인하면 이 폰의 쿠폰과 사진을 새로 올리게 한다.
export async function markAllUnsent() {
  resetCount++;
  await db.transaction('rw', db.coupons, db.images, db.settings, async () => {
    await db.coupons.toCollection().modify({ dirty: 1 });
    await db.images.toCollection().modify({ sent: 0, stored: 0 });
    await db.settings.where('key').startsWith('syncPoint:').delete();
  });
}
