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

// 이 폰의 쿠폰과 이미지, 동기화 기록을 지운다. 화면 설정(만료 임박 기준, 잠금 등)은 남긴다.
export async function clearLocalData() {
  await db.transaction('rw', db.coupons, db.images, db.settings, async () => {
    await db.coupons.clear();
    await db.images.clear();
    const keep = new Set(['threshold', 'showFav', 'showExp', 'expFirst', 'homeOrder', 'lockHash', 'lockSalt', 'lockLen', 'lockDelay']);
    const keys = await db.settings.toCollection().primaryKeys();
    await db.settings.bulkDelete(keys.filter((k) => !keep.has(k) && !k.startsWith('storageDeletes:')));
  });
}

// 서버 데이터를 지운 뒤 다시 로그인하면 이 폰의 사진을 새로 올리게 한다.
export async function markPhotosUnsent() {
  await db.images.toCollection().modify({ synced: 0, sent: 0, stored: 0, cleared: 0 });
}
