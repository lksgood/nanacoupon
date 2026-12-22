import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach } from 'vitest';
import { db } from '../src/lib/db.js';
import { sha256Hex } from '../src/lib/image.js';
import { codeKey, findSameCoupon, findSamePhoto } from '../src/lib/duplicate.js';
import { createCoupon, trashCoupon, restoreCoupon, purgeCoupon, listCoupons } from '../src/lib/coupons.js';

const c = (id, barcodeValue = '', more = {}) => ({ id, barcodeValue, status: 'active', ...more });

describe('비교할 번호', () => {
  it('띄어쓰기와 하이픈 차이는 같은 번호로 본다', () => {
    ['1234-5678-9012', ' 1234 5678 9012 ', '1234–5678–9012', '１２３４５６７８９０１２'].forEach((v) => expect(codeKey(v)).toBe('123456789012'));
  });
  it('비었거나 숫자가 없으면 번호로 보지 않는다', () => {
    ['', '   ', '-', '없음', null, undefined].forEach((v) => expect(codeKey(v)).toBe(''));
  });
  it('앞의 0, 글자의 대소문자, QR 주소의 하이픈은 그대로 구별한다', () => {
    expect(codeKey('0123')).not.toBe(codeKey('123'));
    expect(codeKey('ab12')).not.toBe(codeKey('AB12'));
    expect(codeKey('https://a.kr/1-2')).not.toBe(codeKey('https://a.kr/12'));
  });
});

describe('같은 쿠폰 찾기', () => {
  it('번호가 같으면 찾고, 상품이 같아도 번호가 다르면 막지 않는다', () => {
    const list = [c('a', '1234 5678', { productName: '아메리카노' })];
    expect(findSameCoupon({ barcodeValue: '1234-5678' }, list)).toMatchObject({ by: 'code', coupon: { id: 'a' } });
    expect(findSameCoupon({ barcodeValue: '12345679', productName: '아메리카노' }, list)).toBeNull();
  });
  it('번호가 없는 쿠폰끼리는 번호로 막지 않고, 사진이 같을 때만 막는다', () => {
    const list = [c('a')];
    expect(findSameCoupon({ barcodeValue: '' }, list)).toBeNull();
    expect(findSameCoupon({ barcodeValue: '', samePhotoIds: ['a'] }, list)).toMatchObject({ by: 'photo' });
  });
  it('사진이 같으면 한쪽에만 번호가 있어도 막고, 양쪽 번호가 다르면 막지 않는다', () => {
    expect(findSameCoupon({ barcodeValue: '', samePhotoIds: ['a'] }, [c('a', '111')])).toMatchObject({ by: 'photo' });
    expect(findSameCoupon({ barcodeValue: '111', samePhotoIds: ['a'] }, [c('a')])).toMatchObject({ by: 'photo' });
    expect(findSameCoupon({ barcodeValue: '222', samePhotoIds: ['a'] }, [c('a', '111')])).toBeNull();
  });
  it('휴지통에 있어도 막고, 쓰고 있는 쿠폰이 있으면 그것을 먼저 알려 준다', () => {
    const t = c('t', '111', { status: 'trashed' });
    expect(findSameCoupon({ barcodeValue: '111' }, [t]).coupon.id).toBe('t');
    expect(findSameCoupon({ barcodeValue: '111' }, [t, c('a', '111')]).coupon.id).toBe('a');
  });
  it('완전히 지운 쿠폰은 보지 않는다', () => {
    expect(findSameCoupon({ barcodeValue: '111' }, [c('p', '111', { purged: true })])).toBeNull();
  });
});

describe('정보 고치기', () => {
  const me = c('me', '111');
  it('번호를 다른 쿠폰과 같게 바꾸면 막는다', () => {
    expect(findSameCoupon({ barcodeValue: '2-2-2' }, [me, c('a', '222')], me).coupon.id).toBe('a');
  });
  it('자기 자신과는 겹치지 않고, 이미 겹친 쿠폰도 번호를 안 바꾸면 고칠 수 있다', () => {
    expect(findSameCoupon({ barcodeValue: '111' }, [me], me)).toBeNull();
    expect(findSameCoupon({ barcodeValue: '1 1 1', memo: '새 메모' }, [me, c('a', '111')], me)).toBeNull();
  });
  it('번호를 지우는 것은 막지 않는다', () => {
    expect(findSameCoupon({ barcodeValue: '' }, [me, c('a')], me)).toBeNull();
  });
});

describe('폰에 저장된 쿠폰과 비교', () => {
  beforeEach(async () => { await db.coupons.clear(); await db.images.clear(); });
  const photo = (n) => new Blob([new Uint8Array([n, 2, 3, 4])], { type: 'image/png' });
  const add = async (n, barcodeValue = '') => createCoupon({ fields: { productName: 'x', barcodeValue }, image: { blob: photo(n), sizeBytes: 4, sha256: await sha256Hex(photo(n)) } });

  it('등록, 휴지통, 되돌리기 동안 계속 막고 완전히 지우면 다시 등록할 수 있다', async () => {
    const a = await add(1);
    const look = async () => findSameCoupon({ samePhotoIds: await findSamePhoto(await sha256Hex(photo(1)), 4) }, await listCoupons());
    expect((await look()).coupon.status).toBe('active');
    await trashCoupon(a.id, 'used');
    expect((await look()).coupon.status).toBe('trashed');
    await restoreCoupon(a.id);
    expect((await look()).coupon.status).toBe('active');
    await purgeCoupon(a.id);
    expect(await look()).toBeNull();
  });
  it('서버에서 불러와 해시가 없는 사진도 찾고, 계산한 해시를 적어 둔다', async () => {
    const a = await add(1);
    const b = await add(2);
    for (const x of [a, b]) await db.images.update(x.imageId, { sha256: undefined, sent: 1 });
    expect(await findSamePhoto(await sha256Hex(photo(1)), 4)).toEqual([a.id]);
    expect(await db.images.get(a.imageId)).toMatchObject({ sha256: await sha256Hex(photo(1)), sent: 1 });
  });
  it('크기가 다른 사진은 계산하지 않고, 읽지 못하는 사진이 있어도 멈추지 않는다', async () => {
    await db.images.bulkPut([{ id: 'i1', couponId: 'a', sizeBytes: 9, blob: photo(1) }, { id: 'i2', couponId: 'b', sizeBytes: 4, blob: null }]);
    expect(await findSamePhoto(await sha256Hex(photo(1)), 4)).toEqual([]);
    expect((await db.images.get('i1')).sha256).toBeUndefined();
  });
});
