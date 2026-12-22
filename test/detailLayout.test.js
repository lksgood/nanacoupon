import { describe, it, expect } from 'vitest';
import { DETAIL_BLOCKS, normalizeAfter, barcodeIndex, afterFor, dropIndex } from '../src/lib/detailLayout.js';

const all = [...DETAIL_BLOCKS];
const few = ['info', 'original', 'main', 'manage']; // 금액·메모가 없는 쿠폰

describe('normalizeAfter', () => {
  it('저장된 값이 없거나 모르는 값이면 상품 이름 아래', () => {
    for (const v of [null, undefined, '', 'x', 3, ['info']]) expect(normalizeAfter(v)).toBe('info');
  });
  it('아는 값은 그대로', () => {
    for (const v of ['top', ...DETAIL_BLOCKS]) expect(normalizeAfter(v)).toBe(v);
  });
});

describe('barcodeIndex', () => {
  it('맨 위, 기본 자리, 맨 아래', () => {
    expect(barcodeIndex(all, 'top')).toBe(0);
    expect(barcodeIndex(all, 'info')).toBe(1);
    expect(barcodeIndex(all, 'manage')).toBe(6);
    expect(barcodeIndex(few, 'manage')).toBe(4);
  });
  it('기준 칸이 없는 쿠폰에서는 바로 위 칸 아래로 간다', () => {
    expect(barcodeIndex(few, 'memo')).toBe(1);
    expect(barcodeIndex(['info', 'manage'], 'main')).toBe(1);
  });
});

describe('afterFor', () => {
  it('놓은 자리를 저장했다 읽으면 같은 자리다', () => {
    for (const v of [all, few, ['info', 'manage']]) {
      for (let i = 0; i <= v.length; i++) expect(barcodeIndex(v, afterFor(v, i))).toBe(i);
    }
  });
  it('범위를 벗어나면 끝으로 맞춘다', () => {
    expect(afterFor(few, -1)).toBe('top');
    expect(afterFor(few, 99)).toBe('manage');
  });
});

describe('dropIndex', () => {
  // 이름(100) 바코드(200) 버튼(50) 버튼(50), 간격 10
  const boxes = [{ top: 0, height: 100 }, { top: 110, height: 200 }, { top: 320, height: 50 }, { top: 380, height: 50 }];
  it('조금 움직이면 제자리', () => {
    expect(dropIndex(boxes, 1, 0)).toBe(1);
    expect(dropIndex(boxes, 1, 35)).toBe(1); // 아래 끝이 버튼 가운데(345)에 딱 닿음
    expect(dropIndex(boxes, 1, -60)).toBe(1); // 위 끝이 이름 가운데(50)에 딱 닿음
  });
  it('다른 칸의 가운데를 넘으면 자리를 바꾼다', () => {
    expect(dropIndex(boxes, 1, 36)).toBe(2);
    expect(dropIndex(boxes, 1, -61)).toBe(0);
  });
  it('끝까지 끌면 맨 위와 맨 아래', () => {
    expect(dropIndex(boxes, 1, 120)).toBe(3);
    expect(dropIndex(boxes, 1, -110)).toBe(0);
  });
});
