// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { findDrift, isTyping, keepViewport } from '../src/lib/viewportKeeper.js';

const ok = { innerHeight: 879, top: 0, height: 879, scale: 1, tallest: 879, standalone: true, typing: false };

describe('findDrift', () => {
  it('정상 화면은 건드리지 않는다', () => { expect(findDrift(ok)).toEqual({ kind: null, shift: 0 }); });
  it('화면이 밀린 채 남으면 밀린 만큼 알려 준다', () => { expect(findDrift({ ...ok, top: 68 })).toEqual({ kind: 'offset', shift: 68 }); });
  it('1px 이하 오차는 넘기고 그보다 크면 잡는다', () => {
    expect(findDrift({ ...ok, top: 1 }).kind).toBe(null);
    expect(findDrift({ ...ok, top: 2 })).toEqual({ kind: 'offset', shift: 2 });
  });
  it('보이는 화면의 아래 끝이 이미 맞으면 내리지 않는다', () => { expect(findDrift({ ...ok, top: 24, height: 855 }).shift).toBe(0); });
  it('키보드가 떠 있거나 확대한 동안은 정상으로 본다', () => {
    expect(findDrift({ ...ok, top: 200, height: 500, typing: true }).kind).toBe(null);
    expect(findDrift({ ...ok, top: 200, scale: 2 }).kind).toBe(null);
  });
  it('창이 줄어든 채 남는 건 홈 화면 앱에서만 문제로 본다', () => {
    expect(findDrift({ ...ok, innerHeight: 811, height: 811 }).kind).toBe('short');
    expect(findDrift({ ...ok, innerHeight: 875, height: 875 }).kind).toBe(null);
    expect(findDrift({ ...ok, innerHeight: 811, height: 811, standalone: false }).kind).toBe(null);
  });
});

describe('isTyping', () => {
  const el = (html) => { const d = document.createElement('div'); d.innerHTML = html; return d.firstChild; };
  it('글자나 날짜를 넣는 칸만 입력 중으로 본다', () => {
    ['<input>', '<input type="date">', '<textarea></textarea>', '<select></select>'].forEach((h) => expect(isTyping(el(h))).toBe(true));
    ['<input type="checkbox">', '<input type="file">', '<button></button>'].forEach((h) => expect(isTyping(el(h))).toBe(false));
    expect(isTyping(null)).toBe(false);
  });
});

describe('keepViewport', () => {
  let vv; let stop; let app; let heal;
  const root = document.documentElement;
  const shifted = () => root.style.getPropertyValue('--vv-shift');
  const fire = (t, name, props = {}) => t.dispatchEvent(Object.assign(new Event(name), props));
  const start = () => { stop = keepViewport({ win: window, app, standalone: true }); };
  beforeEach(() => {
    vi.useFakeTimers();
    vv = Object.assign(new EventTarget(), { offsetTop: 0, height: 879, scale: 1 });
    window.visualViewport = vv; window.innerHeight = 879; window.innerWidth = 428;
    document.body.innerHTML = '<div id="app"><input id="q"></div>';
    app = document.getElementById('app');
    heal = null;
    window.scrollY = 300;
    window.scrollTo = vi.fn((x, y) => { window.scrollY = y; heal?.(); });
  });
  afterEach(() => { stop?.(); vi.useRealTimers(); root.className = ''; root.style.cssText = ''; });

  it('정상이면 스크롤하지 않는다', () => {
    start(); fire(window, 'scroll'); vi.advanceTimersByTime(3000);
    expect(window.scrollTo).not.toHaveBeenCalled(); expect(shifted()).toBe('');
  });
  it('밀리면 1px 스크롤로 되돌리고 보던 자리를 지킨다', () => {
    start(); heal = () => { vv.offsetTop = 0; };
    vv.offsetTop = 68; fire(vv, 'scroll'); vi.advanceTimersByTime(3000);
    expect(window.scrollTo).toHaveBeenCalledTimes(2); expect(window.scrollY).toBe(300);
    expect(shifted()).toBe(''); expect(root.style.minHeight).toBe('');
  });
  it('스크롤로 안 돌아오면 한 번만 해 보고 밀린 만큼 내린다. 기준이 돌아오면 바로 푼다', () => {
    start(); vv.offsetTop = 68; fire(vv, 'scroll'); vi.advanceTimersByTime(5000);
    expect(window.scrollTo).toHaveBeenCalledTimes(2);
    expect(shifted()).toBe('68px'); expect(root.classList.contains('vv-shifted')).toBe(true);
    vv.offsetTop = 0; fire(vv, 'scroll');
    expect(shifted()).toBe(''); expect(root.classList.contains('vv-shifted')).toBe(false);
  });
  it('입력 중에는 기다렸다가 키보드가 닫힌 뒤 고친다', () => {
    start(); document.getElementById('q').focus();
    vv.offsetTop = 200; vv.height = 500; fire(vv, 'resize'); vi.advanceTimersByTime(3000);
    expect(window.scrollTo).not.toHaveBeenCalled();
    vv.offsetTop = 68; vv.height = 879; document.getElementById('q').blur(); vi.advanceTimersByTime(3000);
    expect(shifted()).toBe('68px');
  });
  it('손가락이 닿아 있으면 손을 뗀 뒤에 한다', () => {
    start(); fire(document, 'touchstart', { touches: [1] });
    vv.offsetTop = 68; fire(vv, 'scroll'); vi.advanceTimersByTime(3000);
    expect(window.scrollTo).not.toHaveBeenCalled();
    fire(document, 'touchend', { touches: [] }); vi.advanceTimersByTime(3000);
    expect(window.scrollTo).toHaveBeenCalled();
  });
  it('창이 줄어든 채면 화면을 다시 재고, 그대로면 그 높이를 정상으로 보고 멈춘다', () => {
    start(); window.innerHeight = 811; vv.height = 811; fire(window, 'resize'); vi.advanceTimersByTime(5000);
    const n = window.scrollTo.mock.calls.length;
    expect(n).toBeGreaterThan(0); expect(app.style.display).toBe(''); expect(window.scrollY).toBe(300); expect(shifted()).toBe('');
    fire(window, 'scroll'); vi.advanceTimersByTime(5000);
    expect(window.scrollTo).toHaveBeenCalledTimes(n);
  });
  it('화면을 돌려 높이가 달라진 건 문제로 보지 않는다', () => {
    start(); window.innerWidth = 926; window.innerHeight = 428; vv.height = 428; fire(window, 'resize'); vi.advanceTimersByTime(3000);
    expect(window.scrollTo).not.toHaveBeenCalled();
  });
  it('visualViewport가 없는 브라우저에서도 멈추지 않는다', () => { window.visualViewport = undefined; expect(start).not.toThrow(); });
});
