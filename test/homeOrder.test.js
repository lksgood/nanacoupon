import { describe, it, expect } from 'vitest';
import { normalizeOrder, moveSection } from '../src/lib/homeOrder.js';

describe('normalizeOrder', () => {
  it('저장된 순서가 없으면 기본 순서, 예전 설정이 켜져 있었으면 만료 임박이 먼저', () => {
    expect(normalizeOrder(null)).toEqual(['fav', 'exp', 'all']);
    expect(normalizeOrder(undefined, true)).toEqual(['exp', 'fav', 'all']);
  });
  it('저장된 순서가 예전 설정보다 우선한다', () => {
    expect(normalizeOrder(['all', 'fav', 'exp'], true)).toEqual(['all', 'fav', 'exp']);
  });
  it('모르는 이름, 중복, 빠진 영역을 바로잡는다', () => {
    expect(normalizeOrder(['all', 'x', 'all', null])).toEqual(['all', 'fav', 'exp']);
    expect(normalizeOrder([])).toEqual(['fav', 'exp', 'all']);
    expect(normalizeOrder('all')).toEqual(['fav', 'exp', 'all']);
  });
});

describe('moveSection', () => {
  const o = ['fav', 'exp', 'all'];
  it('위아래로 옮긴다', () => {
    expect(moveSection(o, o, 'exp', 0)).toEqual(['exp', 'fav', 'all']);
    expect(moveSection(o, o, 'fav', 2)).toEqual(['exp', 'all', 'fav']);
    expect(moveSection(o, o, 'all', 0)).toEqual(['all', 'fav', 'exp']);
  });
  it('제자리와 범위 밖', () => {
    expect(moveSection(o, o, 'exp', 1)).toEqual(o);
    expect(moveSection(o, o, 'fav', 9)).toEqual(['exp', 'all', 'fav']);
    expect(moveSection(o, o, 'all', -3)).toEqual(['all', 'fav', 'exp']);
  });
  it('숨긴 영역은 자리를 지키고, 보이지 않는 영역은 옮기지 않는다', () => {
    expect(moveSection(o, ['fav', 'all'], 'all', 0)).toEqual(['all', 'exp', 'fav']);
    expect(moveSection(o, ['fav', 'all'], 'exp', 0)).toEqual(o);
  });
  it('원래 배열을 바꾸지 않는다', () => {
    moveSection(o, o, 'all', 0);
    expect(o).toEqual(['fav', 'exp', 'all']);
  });
});
