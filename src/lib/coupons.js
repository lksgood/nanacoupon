import { db } from './db.js';
import { daysLeft, isTrashDue, urgency } from './dates.js';
import { pictureFields } from './categories.js';

export const BOX_COLORS = ['orange', 'sky', 'lemon', 'mint', 'pink'];

export function uuid() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  const b = new Uint8Array(16);
  globalThis.crypto.getRandomValues(b);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

// 쿠폰마다 상자색 하나(의미 없음). id 해시로 고정해서 다시 그려도 같은 색.
export function boxColorFor(id) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return BOX_COLORS[h % BOX_COLORS.length];
}

// 쿠폰 상자의 색 클래스. 기간이 지난 쿠폰은 제 색 대신 회색이고, is-past가 상품 그림도 회색으로 만든다
export function boxClassFor(c, now = new Date()) {
  return urgency(daysLeft(c.expiryDate, now)) === 'expired' ? 'box-gray is-past' : `box-${boxColorFor(c.id)}`;
}

// 만료 임박순, 같으면 최근 등록순, 만료일 없으면 뒤
export function compareByExpiry(a, b, now = new Date()) {
  const da = daysLeft(a.expiryDate, now);
  const dbb = daysLeft(b.expiryDate, now);
  if (da === null && dbb !== null) return 1;
  if (da !== null && dbb === null) return -1;
  if (da !== dbb && da !== null) return da - dbb;
  return (b.createdAt || 0) - (a.createdAt || 0);
}

export function matchesQuery(c, q) {
  const s = (q || '').trim().toLowerCase();
  if (!s) return true;
  return [c.productName, c.issuer, c.memo].some((v) => (v || '').toLowerCase().includes(s));
}

export function isExpiring(c, thresholdDays, now = new Date()) {
  const d = daysLeft(c.expiryDate, now);
  return d !== null && d >= 0 && d <= thresholdDays;
}

export async function createCoupon({ fields, image }) {
  const now = Date.now();
  const id = uuid();
  const imageId = image ? uuid() : null;
  const coupon = {
    id,
    productName: (fields.productName || '').trim() || '이름 없는 쿠폰',
    issuer: (fields.issuer || '').trim(),
    expiryDate: fields.expiryDate || '',
    amount: (fields.amount || '').trim(),
    barcodeValue: (fields.barcodeValue || '').trim(),
    barcodeType: fields.barcodeType || '',
    barcodeRegion: fields.barcodeRegion || null,
    isFavorite: !!fields.isFavorite,
    status: 'active',
    trashReason: null,
    trashedAt: null,
    memo: (fields.memo || '').trim(),
    ...pictureFields(fields),
    imageId,
    imageMime: image?.mimeType || '',
    thumbRegion: fields.thumbRegion || null,
    thumbRev: 0,
    createdAt: now,
    updatedAt: now,
    dirty: 1,
  };
  await db.transaction('rw', db.coupons, db.images, async () => {
    if (image) await db.images.put({ ...image, id: imageId, couponId: id, createdAt: now });
    await db.coupons.put(coupon);
  });
  return coupon;
}

export async function updateCoupon(id, patch) {
  const cur = await db.coupons.get(id);
  if (!cur) throw new Error('쿠폰을 찾을 수 없어요');
  const next = { ...cur, ...patch, id, updatedAt: Math.max(Date.now(), cur.updatedAt + 1), dirty: 1 };
  await db.coupons.put(next);
  return next;
}

// 사용 완료와 삭제는 둘 다 휴지통으로 가고 사유만 다르다
export function trashCoupon(id, reason, now = Date.now()) {
  if (reason !== 'used' && reason !== 'deleted') throw new Error('잘못된 사유예요');
  return updateCoupon(id, { status: 'trashed', trashReason: reason, trashedAt: now });
}
export function restoreCoupon(id) {
  return updateCoupon(id, { status: 'active', trashReason: null, trashedAt: null });
}

// 영구 삭제: 이미지는 지우고, 다른 기기가 알 수 있게 삭제 기록(purged)만 남긴다.
export async function purgeCoupon(id) {
  const cur = await db.coupons.get(id);
  if (!cur) return;
  await db.transaction('rw', db.coupons, db.images, async () => {
    if (cur.imageId) await db.images.delete(cur.imageId);
    await db.coupons.put({
      id,
      purged: true,
      status: 'trashed',
      imageId: null,
      imageRemoved: cur.imageId,
      createdAt: cur.createdAt,
      updatedAt: Math.max(Date.now(), cur.updatedAt + 1),
      dirty: 1,
    });
  });
}

export async function purgeExpiredTrash(now = Date.now()) {
  const rows = await db.coupons.where('status').equals('trashed').toArray();
  let n = 0;
  for (const c of rows) {
    if (!c.purged && c.trashedAt && isTrashDue(c.trashedAt, now)) {
      await purgeCoupon(c.id);
      n++;
    }
  }
  return n;
}

export async function listCoupons() {
  const all = await db.coupons.toArray();
  return all.filter((c) => !c.purged);
}

// 임박 기준 일수. 직접 입력한 글자가 범위 안의 정수가 아니면 null
export const THRESHOLD_MIN = 1;
export const THRESHOLD_MAX = 30;
export function parseThreshold(text) {
  const s = String(text ?? '').trim();
  if (!/^\d+$/.test(s)) return null;
  const n = Number(s);
  return n >= THRESHOLD_MIN && n <= THRESHOLD_MAX ? n : null;
}
