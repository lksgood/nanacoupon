import { describe, it, expect } from 'vitest';
import { suggestProductRegion, findParts, partAt, squareAround } from '../src/lib/product.js';

// 가짜 캡처: 바탕색을 칠하고 그 위에 그림(여러 색), 글자(검은 가는 줄), 바코드를 그린다
function canvas(W, H, bg = [255, 255, 255]) {
  const data = new Uint8ClampedArray(W * H * 4);
  const img = { data, width: W, height: H };
  const rect = (x, y, w, h, color) => {
    for (let yy = y; yy < Math.min(H, y + h); yy++) for (let xx = x; xx < Math.min(W, x + w); xx++) data.set([...(typeof color === 'function' ? color(xx, yy) : color), 255], (yy * W + xx) * 4);
    return img;
  };
  rect(0, 0, W, H, bg);
  return {
    img, rect,
    art: (x, y, w, h) => rect(x, y, w, h, (xx, yy) => { const a = (xx >> 4) % 5; const b = (yy >> 4) % 5; return [40 + a * 45, 30 + b * 40, 200 - a * 20 - b * 15]; }),
    text: (x, y, w) => { for (let i = 0; i < w; i += 9) rect(x + i, y, 4, 22, [30, 30, 30]); },
    bars: (x, y, w, h) => { for (let i = 0; i < w; i += 6) rect(x + i, y, 3, h, [0, 0, 0]); return { x, y, w, h }; },
  };
}
const covers = (r, a) => r.x <= a.x + 3 && r.y <= a.y + 3 && r.x + r.w >= a.x + a.w - 3 && r.y + r.h >= a.y + a.h - 3;
const inImage = (r, W, H) => r.w >= 1 && r.w === r.h && r.x >= 0 && r.y >= 0 && r.x + r.w <= W + 1e-6 && r.y + r.h <= H + 1e-6;

describe('상품 그림 자동으로 찾기', () => {
  it('상품 전체를 담고 옆 글자는 넣지 않는다(흰 카드 왼쪽에 상품, 오른쪽에 이름)', () => {
    const c = canvas(600, 900, [245, 235, 220]);
    c.rect(40, 20, 520, 280, [255, 255, 255]); const bar = c.bars(100, 60, 400, 160);
    c.rect(40, 320, 520, 190, [255, 255, 255]); c.art(70, 360, 170, 110); c.text(290, 400, 200);
    [560, 620, 680].forEach((y) => { c.text(40, y, 120); c.text(400, y, 150); });
    const { found, region } = suggestProductRegion(c.img, bar);
    expect(found).toBe(true);
    expect(covers(region, { x: 70, y: 360, w: 170, h: 110 })).toBe(true);
    expect(region.x + region.w).toBeLessThan(290);
  });
  it('세로로 긴 상품도 위아래가 잘리지 않는다', () => {
    const c = canvas(800, 1600, [255, 220, 30]);
    c.rect(40, 50, 720, 1500, [250, 250, 250]); c.art(250, 140, 300, 540); const bar = c.bars(200, 900, 400, 150);
    const { region } = suggestProductRegion(c.img, bar);
    expect(covers(region, { x: 250, y: 140, w: 300, h: 540 })).toBe(true);
  });
  it('카드 끝까지 꽉 찬 사진도 찾는다', () => {
    const c = canvas(800, 1600, [255, 220, 30]);
    c.rect(40, 50, 720, 1500, [255, 255, 255]); c.art(40, 50, 720, 660); const bar = c.bars(200, 900, 400, 150);
    const { found, region } = suggestProductRegion(c.img, bar);
    expect(found).toBe(true); expect(covers(region, { x: 40, y: 50, w: 720, h: 660 })).toBe(true);
  });
  it('목록처럼 작은 사진 칸 가운데의 작은 상품도 찾는다. 칸이 없거나 구석에 있으면 상품으로 보지 않는다', () => {
    const make = (frame, x) => {
      const c = canvas(1200, 2700); const bar = c.bars(230, 340, 750, 170);
      c.rect(0, 660, 1200, 320, [243, 243, 243]); if (frame) c.rect(45, 700, 230, 230, [255, 255, 255]);
      c.art(x, 740, 90, 150); c.text(315, 780, 400);
      return suggestProductRegion(c.img, bar);
    };
    const { found, region } = make(true, 115);
    expect(found).toBe(true); expect(covers(region, { x: 115, y: 740, w: 90, h: 150 })).toBe(true);
    expect(make(false, 115).found).toBe(false); expect(make(true, 58).found).toBe(false);
  });
  it('글자와 바코드뿐이면 못 찾았다고 하고, 바코드와 겹치지 않는 칸을 준다', () => {
    const c = canvas(400, 800); c.text(100, 100, 200); c.text(80, 160, 240); const bar = c.bars(60, 280, 280, 90);
    const { found, region } = suggestProductRegion(c.img, bar);
    expect(found).toBe(false); expect(inImage(region, 400, 800)).toBe(true); expect(region.y).toBeGreaterThanOrEqual(370);
  });
  it('바코드를 못 읽었어도 찾고, 쿠폰 전체를 상품으로 보지 않는다', () => {
    const c = canvas(800, 1600, [30, 50, 120]);
    c.rect(40, 50, 720, 1500, [250, 250, 250]); c.art(80, 200, 640, 400); c.text(80, 800, 300);
    const { found, region } = suggestProductRegion(c.img, null);
    expect(found).toBe(true); expect(region.w).toBeLessThan(720); expect(covers(region, { x: 80, y: 200, w: 640, h: 400 })).toBe(true);
  });
  it('아주 작거나 한 가지 색이거나 바코드가 꽉 찬 이미지에서도 범위 안을 돌려준다', () => {
    for (const [W, H, bar] of [[1, 1, null], [10, 10, { x: 0, y: 2, w: 10, h: 3 }], [50, 20, { x: 0, y: 0, w: 50, h: 20 }], [900, 200, null], [100, 3000, { x: 0, y: 0, w: 100, h: 50 }]]) {
      const { found, region } = suggestProductRegion(canvas(W, H).img, bar);
      expect(found).toBe(false); expect(inImage(region, W, H)).toBe(true);
    }
  });
});

describe('누른 그림에 맞추기', () => {
  const c = canvas(600, 900); c.art(60, 100, 160, 160); c.art(380, 100, 120, 160); const bar = c.bars(100, 500, 400, 150);
  const parts = findParts(c.img, bar);
  it('누른 쪽 그림을 고른다', () => {
    expect(covers(partAt(parts, 140, 180), { x: 60, y: 100, w: 160, h: 160 })).toBe(true);
    expect(covers(partAt(parts, 440, 180), { x: 380, y: 100, w: 120, h: 160 })).toBe(true);
  });
  it('살짝 빗나가면 가까운 것, 멀거나 바코드를 누르면 없음', () => {
    expect(partAt(parts, 235, 180)).toBe(null);
    expect(partAt(parts, 235, 180, 24).x).toBeLessThan(100);
    expect(partAt(parts, 300, 400, 24)).toBe(null);
    expect(partAt(parts, 300, 570, 24)).toBe(null);
    expect(partAt([], 1, 1, 24)).toBe(null);
  });
  it('가장자리 그림도 칸이 이미지 안에 머문다', () => {
    expect(inImage(squareAround({ x: 0, y: 0, w: 50, h: 300 }, 600, 900), 600, 900)).toBe(true);
    expect(inImage(squareAround({ x: 550, y: 850, w: 50, h: 50 }, 600, 900), 600, 900)).toBe(true);
    expect(inImage(squareAround({ x: 0, y: 0, w: 600, h: 900 }, 600, 900), 600, 900)).toBe(true);
  });
});
