import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach } from 'vitest';
import { db } from '../src/lib/db.js';
import { createCoupon, updateCoupon } from '../src/lib/coupons.js';
import { toRemote } from '../src/lib/sync.js';
import { CATEGORIES, categoryOf, categoryIcon, categoryLine, pictureFields, showsIcon, usedCategories } from '../src/lib/categories.js';

const img = () => ({ blob: new Blob(['a']), thumb: new Blob(['b']), mimeType: 'image/png', sha256: 'x' });

beforeEach(async () => { await db.coupons.clear(); await db.images.clear(); });

describe('카테고리 목록', () => {
  it('key와 이름이 겹치지 않고 모두 그림이 있다', () => {
    expect(new Set(CATEGORIES.map((c) => c.key)).size).toBe(CATEGORIES.length);
    expect(new Set(CATEGORIES.map((c) => c.label)).size).toBe(CATEGORIES.length);
    CATEGORIES.forEach((c) => expect(categoryIcon(c.key)).toContain('<path'));
  });
  it('저장된 쿠폰이 쓰는 key는 바뀌지 않는다', () => {
    expect(CATEGORIES.map((c) => c.key).sort()).toEqual(['beauty', 'burger', 'cafe', 'chicken', 'dessert', 'etc', 'giftcard', 'icecream', 'meal', 'movie', 'pizza', 'store']);
  });
  it('모르는 값은 null과 빈 그림', () => {
    for (const v of ['', undefined, null, 'toString', '<b>']) { expect(categoryOf(v)).toBeNull(); expect(categoryIcon(v)).toBe(''); }
  });
});

describe('쿠폰 상세의 카테고리 줄', () => {
  it('그림과 이름을 보여 주고 누르는 것이 아니다', () => {
    CATEGORIES.forEach((c) => {
      expect(categoryLine(c.key)).toContain('class="caticon"');
      expect(categoryLine(c.key)).toContain(c.label);
      expect(categoryLine(c.key)).not.toMatch(/<button|data-action/);
    });
  });
  it('카테고리가 없거나 모르는 값이면 줄이 없다', () => {
    for (const v of ['', undefined, null, 'new']) expect(categoryLine(v)).toBe('');
  });
});

describe('사진과 아이콘 고르기', () => {
  it('예전 쿠폰(카테고리 없음)은 사진 그대로', () => expect(showsIcon({ imageId: 'i' })).toBe(false));
  it('카테고리만 고르면 사진 그대로, 아이콘을 켜면 아이콘', () => {
    expect(showsIcon({ imageId: 'i', category: 'cafe', useIcon: false })).toBe(false);
    expect(showsIcon({ imageId: 'i', category: 'cafe', useIcon: true })).toBe(true);
  });
  it('사진이 없으면 카테고리 아이콘', () => {
    expect(showsIcon({ imageId: null, category: 'cafe' })).toBe(true);
    expect(showsIcon({ imageId: null })).toBe(false);
  });
  it('이 버전이 모르는 카테고리면 사진으로 돌아간다', () => expect(showsIcon({ imageId: 'i', category: 'new', useIcon: true })).toBe(false));
  it('카테고리 없이 아이콘만 켤 수 없다', () => {
    expect(pictureFields({ category: '', useIcon: true })).toEqual({ category: '', useIcon: false });
    expect(pictureFields({ category: 'nope', useIcon: true })).toEqual({ category: '', useIcon: false });
    expect(pictureFields()).toEqual({ category: '', useIcon: false });
  });
});

describe('저장과 동기화', () => {
  it('등록할 때 저장되고 서버로 올릴 값에 들어간다', async () => {
    const c = await createCoupon({ fields: { productName: '커피', category: 'cafe', useIcon: true }, image: img() });
    expect(await db.coupons.get(c.id)).toMatchObject({ category: 'cafe', useIcon: true });
    expect(toRemote(c)).toMatchObject({ category: 'cafe', useIcon: true });
    expect(await db.images.get(c.imageId)).toBeTruthy(); // 아이콘을 골라도 원본 사진은 남는다
  });
  it('고르지 않아도 저장된다', async () => {
    expect(await createCoupon({ fields: {}, image: null })).toMatchObject({ category: '', useIcon: false });
  });
  it('다른 값을 고쳐도 카테고리는 남는다', async () => {
    const c = await createCoupon({ fields: { category: 'pizza', useIcon: true }, image: img() });
    expect(await updateCoupon(c.id, { isFavorite: true })).toMatchObject({ category: 'pizza', useIcon: true, isFavorite: true });
  });
});

describe('홈에 보일 카테고리', () => {
  it('가진 것만 정해진 순서로, 중복 없이', () => {
    expect(usedCategories([{ category: 'etc' }, { category: 'cafe' }, { category: 'cafe' }, {}, { category: 'new' }]).map((c) => c.key)).toEqual(['cafe', 'etc']);
    expect(usedCategories([])).toEqual([]);
  });
});

describe('상품권 이름', () => {
  it('이름만 짧게 하고 저장된 키는 그대로라 예전 쿠폰도 이어진다', () => {
    expect(categoryOf('giftcard').label).toBe('상품권');
    expect(usedCategories([{ category: 'giftcard' }]).map((c) => c.label)).toEqual(['상품권']);
  });
});
