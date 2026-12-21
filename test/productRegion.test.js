import { describe, it, expect } from 'vitest';
import { suggestProductRegion } from '../src/lib/image.js';

// 흰 바탕에 색 있는 사각형(상품 그림)을 그린 가짜 캡처
function fake(W, H, art, barcodeY = null) {
  const data = new Uint8ClampedArray(W * H * 4).fill(255);
  for (let y = art.y; y < art.y + art.h; y++) {
    for (let x = art.x; x < art.x + art.w; x++) {
      const i = (y * W + x) * 4;
      const v = ((x + y) >> 2) % 2 ? 20 : 200; // 무늬가 있는 곳
      data[i] = v; data[i + 1] = 60; data[i + 2] = 180;
    }
  }
  if (barcodeY !== null) {
    for (let y = barcodeY; y < barcodeY + 40; y++) for (let x = 20; x < W - 20; x += 6) { const i = (y * W + x) * 4; data[i] = data[i + 1] = data[i + 2] = 0; }
  }
  return { data, width: W, height: H };
}

describe('상품 이미지 자동 추정', () => {
  it('그림이 있는 곳을 고른다(세로로 긴 캡처)', () => {
    const img = fake(400, 800, { x: 60, y: 120, w: 280, h: 280 }, 600);
    const r = suggestProductRegion(img, { x: 20, y: 600, w: 360, h: 40 });
    expect(r.w).toBe(r.h);
    // 고른 칸이 그림과 크게 겹친다
    const ox = Math.max(0, Math.min(r.x + r.w, 340) - Math.max(r.x, 60));
    const oy = Math.max(0, Math.min(r.y + r.h, 400) - Math.max(r.y, 120));
    expect((ox * oy) / (r.w * r.h)).toBeGreaterThan(0.6);
  });
  it('바코드 아래쪽 그림은 고르지 않는다(바코드 위 영역 안에서만)', () => {
    const img = fake(400, 800, { x: 60, y: 120, w: 200, h: 200 }, 500);
    const r = suggestProductRegion(img, { x: 20, y: 500, w: 360, h: 40 });
    expect(r.y + r.h).toBeLessThanOrEqual(500);
  });
  it('바코드가 없으면 전체에서 고른다', () => {
    const r = suggestProductRegion(fake(300, 300, { x: 100, y: 100, w: 100, h: 100 }), null);
    expect(r.w).toBeGreaterThan(0);
    expect(r.x).toBeGreaterThanOrEqual(0);
    expect(r.x + r.w).toBeLessThanOrEqual(300);
    expect(r.y + r.h).toBeLessThanOrEqual(300);
  });
  it('아주 작은 이미지·바코드가 맨 위에 있어도 던지지 않고 범위 안', () => {
    for (const [W, H, bc] of [[1, 1, null], [10, 10, { x: 0, y: 2, w: 10, h: 3 }], [50, 20, { x: 0, y: 0, w: 50, h: 5 }]]) {
      const r = suggestProductRegion(fake(W, H, { x: 0, y: 0, w: 1, h: 1 }), bc);
      expect(r.w).toBeGreaterThanOrEqual(1);
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.y).toBeGreaterThanOrEqual(0);
      expect(r.x + r.w).toBeLessThanOrEqual(W);
    }
  });
  it('가로로 긴 영역에서는 가로로만 움직인다(정사각형 유지)', () => {
    const img = fake(800, 300, { x: 500, y: 20, w: 240, h: 240 });
    const r = suggestProductRegion(img, null);
    expect(r.w).toBe(r.h);
    expect(r.w).toBeLessThanOrEqual(300);
    expect(r.w).toBeGreaterThan(150);
    expect(r.x).toBeGreaterThanOrEqual(480); // 그림 위치
    expect(r.x + r.w).toBeLessThanOrEqual(760);
  });
  it('바코드가 맨 위에 있으면 바코드 아래에서 고른다', () => {
    const img = fake(400, 800, { x: 100, y: 400, w: 200, h: 200 });
    const r = suggestProductRegion(img, { x: 20, y: 40, w: 360, h: 120 });
    expect(r.y).toBeGreaterThanOrEqual(164);
    expect(r.y + r.h).toBeLessThanOrEqual(800);
  });
});
