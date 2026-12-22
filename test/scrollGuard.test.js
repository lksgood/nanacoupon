// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { canScrollInside, guardScroll } from '../src/lib/scrollGuard.js';

let root; let sheet; let item;
const size = (el, scrollHeight, clientHeight) => {
  Object.defineProperty(el, 'scrollHeight', { value: scrollHeight, configurable: true });
  Object.defineProperty(el, 'clientHeight', { value: clientHeight, configurable: true });
};
const touch = (el, type, ys) => {
  const e = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(e, 'touches', { value: ys.map((clientY) => ({ clientY })) });
  el.dispatchEvent(e);
  return e.defaultPrevented; // true면 화면이 안 움직인다
};
beforeEach(() => {
  document.body.innerHTML = '<div id="r"><div id="s" style="overflow-y:auto"><b id="i"></b></div></div>';
  root = document.getElementById('r'); sheet = document.getElementById('s'); item = document.getElementById('i');
  size(sheet, 300, 300);
  guardScroll(root);
});

describe('떠 있는 화면에서 뒤 페이지 밀림 막기', () => {
  it('위로 밀든 아래로 밀든 막는다', () => {
    touch(item, 'touchstart', [500]); expect(touch(item, 'touchmove', [300])).toBe(true);
    touch(item, 'touchstart', [300]); expect(touch(item, 'touchmove', [500])).toBe(true);
  });
  it('떠 있는 화면 밖은 건드리지 않는다', () => {
    touch(document.body, 'touchstart', [500]); expect(touch(document.body, 'touchmove', [300])).toBe(false);
  });
  it('길어서 스크롤되는 시트는 움직일 수 있는 방향만 둔다', () => {
    size(sheet, 600, 300);
    expect(canScrollInside(item, root, -10)).toBe(true);
    expect(canScrollInside(item, root, 10)).toBe(false); // 맨 위에서 아래로
    sheet.scrollTop = 300;
    expect(canScrollInside(item, root, -10)).toBe(false); // 맨 아래에서 위로
    expect(canScrollInside(item, root, 10)).toBe(true);
  });
  it('넘치지만 스크롤 칸이 아니면 막는다', () => {
    size(sheet, 600, 300); sheet.style.overflowY = 'hidden';
    expect(canScrollInside(item, root, -10)).toBe(false);
  });
  it('시트를 스크롤하다 끝에 닿아도 그 동작 동안은 판단을 바꾸지 않고, 다음 동작에서 막는다', () => {
    size(sheet, 600, 300);
    touch(item, 'touchstart', [500]); expect(touch(item, 'touchmove', [450])).toBe(false);
    sheet.scrollTop = 300; expect(touch(item, 'touchmove', [200])).toBe(false);
    touch(item, 'touchstart', [500]); expect(touch(item, 'touchmove', [450])).toBe(true);
  });
  it('두 손가락은 막는다', () => {
    size(sheet, 600, 300);
    touch(item, 'touchstart', [500, 200]); expect(touch(item, 'touchmove', [400, 300])).toBe(true);
  });
});
