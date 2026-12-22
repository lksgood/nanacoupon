import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach } from 'vitest';
import { db } from '../src/lib/db.js';
import {
  createCoupon, updateCoupon, trashCoupon, restoreCoupon, purgeCoupon, purgeExpiredTrash,
  listCoupons, compareByExpiry, matchesQuery, isExpiring, boxColorFor, boxClassFor, uuid, BOX_COLORS, parseThreshold,
} from '../src/lib/coupons.js';
import { DAY_MS } from '../src/lib/dates.js';

const blob = (n = 8) => new Blob([new Uint8Array(n)], { type: 'image/png' });
const img = () => ({ blob: blob(), thumb: blob(4), mimeType: 'image/png', sizeBytes: 8, width: 1, height: 1, sha256: 'abc' + Math.random() });

beforeEach(async () => {
  await db.coupons.clear();
  await db.images.clear();
});

describe('등록', () => {
  it('쿠폰과 이미지를 함께 저장하고 dirty 표시', async () => {
    const c = await createCoupon({ fields: { productName: ' 아메리카노 ', barcodeValue: '123' }, image: img() });
    expect(c.productName).toBe('아메리카노');
    expect(c.status).toBe('active');
    expect(c.dirty).toBe(1);
    expect(await db.images.get(c.imageId)).toBeTruthy();
    expect((await db.images.get(c.imageId)).couponId).toBe(c.id);
  });
  it('이름이 비면 기본 이름, 이미지·바코드·기한 없어도 등록', async () => {
    const c = await createCoupon({ fields: {}, image: null });
    expect(c.productName).toBe('이름 없는 쿠폰');
    expect(c.imageId).toBeNull();
    expect(c.expiryDate).toBe('');
  });
  it('id는 UUID v4 모양이고 겹치지 않는다', () => {
    const a = uuid(); const b = uuid();
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(a).not.toBe(b);
  });
  it('상자색은 id마다 고정이고 5색 안', () => {
    const id = uuid();
    expect(boxColorFor(id)).toBe(boxColorFor(id));
    expect(BOX_COLORS).toContain(boxColorFor(id));
  });
  it('기간이 지난 쿠폰만 회색 상자, 만료 당일과 기한 없는 쿠폰은 제 색', () => {
    const now = new Date(2026, 11, 23, 23, 59);
    const box = (expiryDate) => boxClassFor({ id: 'a', expiryDate }, now);
    const own = `box-${boxColorFor('a')}`;
    expect(box('2026-12-22')).toBe('box-gray is-past');
    ['2026-12-23', '2026-12-24', '', undefined, '2026-13-01'].forEach((d) => expect(box(d)).toBe(own));
  });
});

describe('휴지통 상태 전이', () => {
  it('사용 완료·삭제 모두 휴지통으로 가고 사유가 다르다', async () => {
    const a = await createCoupon({ fields: { productName: 'a' } });
    const b = await createCoupon({ fields: { productName: 'b' } });
    await trashCoupon(a.id, 'used', 1000);
    await trashCoupon(b.id, 'deleted', 2000);
    expect(await db.coupons.get(a.id)).toMatchObject({ status: 'trashed', trashReason: 'used', trashedAt: 1000 });
    expect(await db.coupons.get(b.id)).toMatchObject({ status: 'trashed', trashReason: 'deleted' });
  });
  it('잘못된 사유는 거부', () => {
    expect(() => trashCoupon('x', 'foo')).toThrow();
  });
  it('복구하면 즐겨찾기 등 이전 상태를 유지', async () => {
    const c = await createCoupon({ fields: { productName: 'a', isFavorite: true, expiryDate: '2027-01-01' } });
    await trashCoupon(c.id, 'used');
    const r = await restoreCoupon(c.id);
    expect(r).toMatchObject({ status: 'active', trashReason: null, trashedAt: null, isFavorite: true, expiryDate: '2027-01-01' });
  });
  it('없는 쿠폰 수정은 오류', async () => {
    await expect(updateCoupon('nope', { memo: 'x' })).rejects.toThrow();
  });
  it('수정할 때마다 updatedAt이 커진다(같은 밀리초여도)', async () => {
    const c = await createCoupon({ fields: { productName: 'a' } });
    const a = await updateCoupon(c.id, { memo: '1' });
    const b = await updateCoupon(c.id, { memo: '2' });
    expect(a.updatedAt).toBeGreaterThan(c.updatedAt);
    expect(b.updatedAt).toBeGreaterThan(a.updatedAt);
  });
});

describe('영구 삭제', () => {
  it('이미지를 지우고 삭제 기록만 남긴다(이름 등 내용은 안 남음)', async () => {
    const c = await createCoupon({ fields: { productName: '비밀', barcodeValue: '999', memo: 'm' }, image: img() });
    await purgeCoupon(c.id);
    const t = await db.coupons.get(c.id);
    expect(t.purged).toBe(true);
    expect(t.productName).toBeUndefined();
    expect(t.barcodeValue).toBeUndefined();
    expect(t.imageRemoved).toBe(c.imageId);
    expect(await db.images.get(c.imageId)).toBeUndefined();
    expect((await listCoupons()).length).toBe(0);
  });
  it('없는 id는 조용히 지나간다', async () => {
    await expect(purgeCoupon('nope')).resolves.toBeUndefined();
  });
  it('30일 직전은 남기고 30일부터 지운다', async () => {
    const now = Date.UTC(2027, 0, 31);
    const keep = await createCoupon({ fields: { productName: 'keep' } });
    const gone = await createCoupon({ fields: { productName: 'gone' } });
    const active = await createCoupon({ fields: { productName: 'active' } });
    await trashCoupon(keep.id, 'deleted', now - 30 * DAY_MS + 1000);
    await trashCoupon(gone.id, 'used', now - 30 * DAY_MS);
    const n = await purgeExpiredTrash(now);
    expect(n).toBe(1);
    expect((await db.coupons.get(gone.id)).purged).toBe(true);
    expect((await db.coupons.get(keep.id)).purged).toBeUndefined();
    expect((await db.coupons.get(active.id)).status).toBe('active');
    expect(await purgeExpiredTrash(now)).toBe(0); // 두 번 돌려도 중복 처리 없음
  });
});

describe('정렬·검색·임박', () => {
  const now = new Date(2026, 11, 21, 12);
  const mk = (expiryDate, createdAt, productName = 'x', issuer = '') => ({ expiryDate, createdAt, productName, issuer });
  it('만료 임박순, 같으면 최근 등록순, 기한 없으면 뒤', () => {
    const list = [mk('', 5, 'none'), mk('2026-12-30', 1, 'late'), mk('2026-12-25', 1, 'old'), mk('2026-12-25', 9, 'new')];
    list.sort((a, b) => compareByExpiry(a, b, now));
    expect(list.map((c) => c.productName)).toEqual(['new', 'old', 'late', 'none']);
  });
  it('이름·가게·메모로 검색, 빈 검색어는 전체', () => {
    expect(matchesQuery(mk('', 1, '아메리카노', '메가MGC커피'), '메가')).toBe(true);
    expect(matchesQuery(mk('', 1, '아메리카노', ''), '  ')).toBe(true);
    expect(matchesQuery(mk('', 1, '아메리카노', '메가'), '버거')).toBe(false);
    expect(matchesQuery({ productName: 'a', memo: '공항 매장 제외' }, '공항')).toBe(true);
  });
  it('임박 계산은 기한 없음·지난 쿠폰 제외, 기준일 경계 포함', () => {
    expect(isExpiring({ expiryDate: '2026-12-28' }, 7, now)).toBe(true);
    expect(isExpiring({ expiryDate: '2026-12-29' }, 7, now)).toBe(false);
    expect(isExpiring({ expiryDate: '2026-12-20' }, 7, now)).toBe(false);
    expect(isExpiring({ expiryDate: '' }, 7, now)).toBe(false);
  });
});

describe('임박 기준 직접 입력', () => {
  it('1~30 정수만 받는다(경계값 포함)', () => {
    for (const [t, n] of [['1', 1], ['30', 30], [' 14 ', 14], ['07', 7], [7, 7]]) expect(parseThreshold(t)).toBe(n);
  });
  it('빈 값, 범위 밖, 숫자가 아닌 값은 null', () => {
    for (const t of ['', '  ', null, undefined, '0', '31', '999', '-3', '3.5', '일주일', '7일']) expect(parseThreshold(t)).toBe(null);
  });
});
