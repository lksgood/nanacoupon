import 'fake-indexeddb/auto';
import { describe, it, expect } from 'vitest';
import { decideOwner } from '../src/lib/account.js';
import { db, setSetting, getSetting, clearLocalData } from '../src/lib/db.js';

describe('쿠폰 주인 판단', () => {
  it('기록이 없으면 지금 계정을 주인으로 삼는다(이전 버전 폰 포함)', () => {
    expect(decideOwner({ ownerUid: null, uid: 'a', hasLocalCoupons: true })).toBe('adopt');
    expect(decideOwner({ ownerUid: undefined, uid: 'a', hasLocalCoupons: false })).toBe('adopt');
  });
  it('같은 계정이면 그대로', () => { expect(decideOwner({ ownerUid: 'a', uid: 'a', hasLocalCoupons: true })).toBe('same'); });
  it('다른 계정인데 쿠폰이 남아 있으면 충돌로 묻는다', () => { expect(decideOwner({ ownerUid: 'a', uid: 'b', hasLocalCoupons: true })).toBe('conflict'); });
  it('다른 계정이어도 쿠폰이 없으면 그냥 넘어간다', () => { expect(decideOwner({ ownerUid: 'a', uid: 'b', hasLocalCoupons: false })).toBe('adopt'); });
});

describe('이 폰 데이터 지우기', () => {
  it('쿠폰·이미지·동기화 기록은 지우고, 화면·잠금 설정은 남긴다', async () => {
    await db.coupons.put({ id: 'c1', status: 'active', updatedAt: 1 });
    await db.images.put({ id: 'i1', couponId: 'c1' });
    await setSetting('lastSyncAt', 5); await setSetting('allowed:u1', true); await setSetting('ownerUid', 'u1');
    await setSetting('threshold', 10); await setSetting('lockHash', 'h'); await setSetting('lockSalt', 's');
    await clearLocalData();
    expect(await db.coupons.count()).toBe(0);
    expect(await db.images.count()).toBe(0);
    expect(await getSetting('lastSyncAt', null)).toBeNull();
    expect(await getSetting('allowed:u1', false)).toBe(false);
    expect(await getSetting('ownerUid', null)).toBeNull();
    expect(await getSetting('threshold', 7)).toBe(10);
    expect(await getSetting('lockHash', '')).toBe('h');
  });
  it('비어 있어도 오류 없이 끝난다', async () => { await expect(clearLocalData()).resolves.toBeUndefined(); });
});
