// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { MAX_ZOOM, fitSize, clampView, zoomAt, zoomable } from '../src/lib/imageZoom.js';

const stage = { width: 400, height: 800 };
const base = { width: 400, height: 600 };
const zero = { x: 0, y: 0 };

describe('원본 이미지 확대 계산', () => {
  it('화면 칸에 꼭 맞춘다(작은 그림은 키운다)', () => {
    expect(fitSize({ width: 1000, height: 1500 }, stage)).toEqual(base);
    expect(fitSize({ width: 100, height: 400 }, stage)).toEqual({ width: 200, height: 800 });
  });
  it('1배보다 작게, 최대보다 크게는 안 된다', () => {
    expect(clampView({ scale: 0.2, x: 50, y: 50 }, base, stage)).toEqual({ scale: 1, x: 0, y: 0 });
    expect(clampView({ scale: 99, x: 0, y: 0 }, base, stage).scale).toBe(MAX_ZOOM);
  });
  it('그림 끝까지만 밀린다. 칸보다 작은 방향은 가운데에 둔다', () => {
    expect(clampView({ scale: 2, x: 999, y: -999 }, base, stage)).toEqual({ scale: 2, x: 200, y: -200 });
    expect(clampView({ scale: 1.2, x: 0, y: 999 }, base, stage).y).toBe(0);
  });
  it('누른 지점을 그 자리에 둔 채 커진다', () => {
    expect(zoomAt({ scale: 1, x: 0, y: 0 }, 2, { x: 100, y: 100 }, { x: 100, y: 100 }, base, stage)).toEqual({ scale: 2, x: -100, y: -100 });
  });
  it('최대 배율에서 더 벌려도 화면이 튀지 않는다', () => {
    const v = { scale: MAX_ZOOM, x: 100, y: 100 };
    expect(zoomAt(v, 2, zero, zero, base, stage)).toEqual(v);
  });
});

describe('원본 이미지 손가락 동작', () => {
  let box; let img;
  const width = () => parseFloat(img.style.width);
  const shift = () => img.style.transform.match(/-?[\d.]+(?=px)/g).map(Number);
  const send = (type, id, x, y, time = 0) => {
    const e = new MouseEvent(type, { clientX: x, clientY: y });
    Object.defineProperties(e, { pointerId: { value: id }, timeStamp: { value: time } });
    box.dispatchEvent(e);
  };
  const tap = (x, y, time) => { send('pointerdown', 1, x, y, time); send('pointerup', 1, x, y, time + 50); };

  beforeEach(() => {
    document.body.innerHTML = '<div id="s"><img id="i"></div>';
    box = document.getElementById('s'); img = document.getElementById('i');
    Object.defineProperty(box, 'clientWidth', { value: 400 });
    Object.defineProperty(box, 'clientHeight', { value: 800 });
    box.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 800 });
    Object.defineProperty(img, 'naturalWidth', { value: 1000 });
    Object.defineProperty(img, 'naturalHeight', { value: 1500 });
    zoomable(box, img);
  });

  it('처음에는 화면에 맞춰 가운데에 둔다', () => {
    expect(width()).toBe(400);
    expect(shift()).toEqual([0, 100]);
  });
  it('두 손가락을 벌리면 커지고 오므리면 원래 크기까지만 작아진다', () => {
    send('pointerdown', 1, 150, 400); send('pointerdown', 2, 250, 400);
    send('pointermove', 2, 350, 400);
    expect(width()).toBeCloseTo(800);
    send('pointermove', 2, 160, 400);
    expect(width()).toBe(400);
    expect(shift()).toEqual([0, 100]);
  });
  it('두 번 톡하면 2.5배, 다시 두 번 톡하면 원래 크기', () => {
    tap(200, 400, 0); tap(200, 400, 150);
    expect(width()).toBe(1000);
    tap(200, 400, 1000); tap(200, 400, 1150);
    expect(width()).toBe(400);
  });
  it('한 번 톡이나 늦은 두 번째 톡은 확대하지 않는다', () => {
    tap(200, 400, 0); tap(200, 400, 900);
    expect(width()).toBe(400);
  });
  it('확대한 채 한 손가락으로 밀고, 두 손가락 뒤에 하나를 떼도 이어서 밀린다', () => {
    tap(200, 400, 0); tap(200, 400, 150);
    const [x] = shift();
    send('pointerdown', 1, 200, 400); send('pointerdown', 2, 300, 400);
    send('pointerup', 2, 300, 400);
    send('pointermove', 1, 250, 400);
    expect(shift()[0]).toBe(x + 50);
  });
  it('취소된 손가락은 남지 않는다', () => {
    send('pointerdown', 1, 100, 400); send('pointercancel', 1, 100, 400);
    send('pointerdown', 2, 200, 400); send('pointermove', 2, 300, 400);
    expect(width()).toBe(400);
  });
});
