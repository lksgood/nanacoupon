import { describe, it, expect } from 'vitest';
import { listCount } from '../src/lib/listCount.js';

describe('전체 쿠폰 개수', () => {
  it('거르지 않으면 전체 개수만', () => {
    expect(listCount(5, 5)).toEqual(['5개', '']);
  });
  it('필터를 고르면 걸러진 개수를 따로', () => {
    expect(listCount(5, 1, { filtered: true })).toEqual(['5개', '(필터됨 1개)']);
  });
  it('걸러진 것이 0개이거나 전부여도 보여 준다', () => {
    expect(listCount(5, 0, { filtered: true })[1]).toBe('(필터됨 0개)');
    expect(listCount(5, 5, { filtered: true })[1]).toBe('(필터됨 5개)');
  });
  it('검색만 하면 검색됨, 필터와 같이 쓰면 필터됨', () => {
    expect(listCount(5, 2, { searching: true })[1]).toBe('(검색됨 2개)');
    expect(listCount(5, 1, { searching: true, filtered: true })[1]).toBe('(필터됨 1개)');
  });
  it('쿠폰이 하나도 없으면 0개만', () => {
    expect(listCount(0, 0, { filtered: true })).toEqual(['0개', '']);
  });
});
