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
