// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { isTyping, keyboardHeight, liftField, lockPage, screenReport, scrollToTop } from '../src/lib/appShell.js';

describe('화면 구조', () => {
  const read = (f) => readFileSync(`src/${f}`, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  it('position:fixed를 쓰지 않는다(iPhone에서 아래에 틈이 생기는 원인)', () => {
    ['app.css', 'tokens.css', 'main.js'].forEach((f) => expect(read(f)).not.toMatch(/position:\s*fixed/));
  });
  it('페이지 스크롤에 기대는 코드가 없다', () => {
    ['main.js', 'lib/barcodeDrag.js', 'lib/sectionDrag.js'].forEach((f) => expect(read(f)).not.toMatch(/window\.(scroll|innerHeight)/));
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

describe('keyboardHeight', () => {
  const open = { innerHeight: 879, height: 540, scale: 1, typing: true };
  it('입력 중에 가린 높이', () => { expect(keyboardHeight(open)).toBe(339); });
  it('100px까지는 키보드로 보지 않는다', () => {
    expect(keyboardHeight({ ...open, height: 779 })).toBe(0);
    expect(keyboardHeight({ ...open, height: 778 })).toBe(101);
  });
  it('입력이 끝났거나 확대한 상태면 0', () => {
    expect(keyboardHeight({ ...open, typing: false })).toBe(0);
    expect(keyboardHeight({ ...open, scale: 2 })).toBe(0);
  });
});

describe('lockPage', () => {
  let vv; let stop; const root = document.documentElement;
  const fire = (t, name) => t.dispatchEvent(new Event(name));
  beforeEach(() => {
    vi.useFakeTimers();
    vv = Object.assign(new EventTarget(), { offsetTop: 0, height: 879, scale: 1 });
    window.visualViewport = vv; window.innerHeight = 879; window.scrollX = 0; window.scrollY = 0;
    window.scrollTo = vi.fn((x, y) => { window.scrollY = y; });
    document.body.innerHTML = '<input id="q"><input id="r">';
  });
  afterEach(() => { stop?.(); vi.useRealTimers(); root.style.cssText = ''; root.className = ''; });

  it('가만히 있으면 아무것도 하지 않는다', () => { stop = lockPage(); fire(window, 'resize'); expect(window.scrollTo).not.toHaveBeenCalled(); });
  it('페이지가 밀리면 바로 처음 자리로 둔다', () => {
    stop = lockPage(); window.scrollY = 68; fire(window, 'scroll');
    expect(window.scrollY).toBe(0);
  });
  it('입력 중에는 두고 여백을 주며, 끝나면 되돌리고 여백을 없앤다', () => {
    stop = lockPage(); document.getElementById('q').focus();
    vv.height = 540; window.scrollY = 120; fire(vv, 'resize');
    expect(window.scrollTo).not.toHaveBeenCalled(); expect(root.style.getPropertyValue('--kb')).toBe('339px');
    document.getElementById('r').focus(); vi.runAllTimers(); // 다음 칸으로 넘어가도 유지
    expect(window.scrollY).toBe(120); expect(root.style.getPropertyValue('--kb')).toBe('339px');
    document.getElementById('r').blur(); vi.runAllTimers();
    expect(window.scrollY).toBe(0); expect(root.style.getPropertyValue('--kb')).toBe('');
  });
  it('적는 동안 typing을 붙이고, 칸이 바뀔 때만 한 번씩 알린다. 키보드 높이가 0으로 나와도 된다', () => {
    const seen = vi.fn(); stop = lockPage({ touch: true, onType: (el) => seen(el.id, root.classList.contains('typing')) });
    document.getElementById('q').focus(); fire(vv, 'resize'); fire(window, 'scroll');
    document.getElementById('r').focus(); vi.runAllTimers();
    expect(seen.mock.calls).toEqual([['q', true], ['r', true]]);
    document.getElementById('r').blur(); vi.runAllTimers(); expect(root.classList.contains('typing')).toBe(false);
    document.getElementById('r').focus(); expect(seen).toHaveBeenCalledTimes(3); // 같은 칸을 다시 눌러도 알린다
  });
  it('손으로 쓰는 기기가 아니거나 날짜 칸이면 typing을 붙이지 않는다', () => {
    stop = lockPage({ touch: false }); document.getElementById('q').focus(); expect(root.classList.contains('typing')).toBe(false); stop();
    document.body.innerHTML = '<input id="d" type="date">'; stop = lockPage({ touch: true });
    document.getElementById('d').focus(); expect(root.classList.contains('typing')).toBe(false);
  });
  it('밀린 거리를 적고, 끝나면 지운다', () => {
    const pan = () => root.style.getPropertyValue('--pan'); Object.defineProperty(root, 'clientHeight', { configurable: true, value: 879 });
    stop = lockPage({ touch: true, onStatusTap: vi.fn() }); document.getElementById('q').focus();
    fire(window, 'scroll'); expect(pan()).toBe(''); // 시계 누르기용 1px은 세지 않는다
    window.scrollY = 306; fire(window, 'scroll'); expect(pan()).toBe('305px'); // 가린 높이를 몰라도 따라간다
    window.scrollY = 101; vv.offsetTop = 20; fire(vv, 'scroll'); expect(pan()).toBe('120px');
    vv.height = 540; window.scrollY = 900; fire(vv, 'resize'); expect(pan()).toBe('339px'); // 가린 높이를 알면 그보다 더 가지 않는다
    window.scrollY = -30; vv.offsetTop = 0; fire(window, 'scroll'); expect(pan()).toBe('');
    window.scrollY = 200; fire(window, 'scroll'); document.getElementById('q').blur(); vi.runAllTimers(); expect(pan()).toBe(''); expect(window.scrollY).toBe(1);
    delete root.clientHeight;
  });
  describe('시계 누르기', () => {
    let tap;
    const start = () => { tap = vi.fn(); stop = lockPage({ onStatusTap: tap }); };
    const toTop = () => { window.scrollY = 0; fire(window, 'scroll'); };
    const touch = (name, n) => document.dispatchEvent(Object.assign(new Event(name), { touches: Array(n).fill(1) }));
    const quiet = () => vi.advanceTimersByTime(1000);

    it('켜면 1px 내려 두고, 0으로 올라가면 한 번 알린 뒤 되돌린다. 다시 눌러도 된다', () => {
      start(); expect(window.scrollY).toBe(1); quiet();
      toTop(); toTop(); expect(tap).toHaveBeenCalledTimes(1);
      quiet(); expect(window.scrollY).toBe(1);
      toTop(); expect(tap).toHaveBeenCalledTimes(2);
    });
    it('손가락으로 민 것은 누르기로 보지 않고 자리만 되돌린다', () => {
      start(); quiet(); touch('touchstart', 1); toTop(); quiet(); expect(window.scrollY).toBe(0);
      touch('touchend', 0); quiet(); expect(window.scrollY).toBe(1); expect(tap).not.toHaveBeenCalled();
    });
    it('페이지가 제자리면 손을 뗀 지 0.2초 만에 눌러도 받는다', () => {
      start(); quiet(); touch('touchstart', 1); touch('touchend', 0); vi.advanceTimersByTime(200); toTop();
      expect(tap).toHaveBeenCalledTimes(1);
    });
    it('누르는 동안 누른 칸이 사라져도 손을 뗀 것을 안다', () => {
      start(); quiet(); const q = document.getElementById('q');
      q.dispatchEvent(Object.assign(new Event('touchstart', { bubbles: true }), { touches: [1] })); q.remove();
      q.dispatchEvent(Object.assign(new Event('touchend', { bubbles: true }), { touches: [] })); vi.advanceTimersByTime(200); toTop();
      expect(tap).toHaveBeenCalledTimes(1);
    });
    it('키보드가 닫히거나 화면 크기가 바뀌며 올라간 것은 누르기로 보지 않는다', () => {
      start(); quiet(); document.getElementById('q').focus(); window.scrollY = 120; fire(window, 'scroll');
      document.getElementById('q').blur(); toTop(); quiet(); expect(window.scrollY).toBe(1);
      fire(window, 'resize'); toTop(); quiet();
      expect(tap).not.toHaveBeenCalled(); expect(window.scrollY).toBe(1);
    });
    it('안 켜면 0에 머문다', () => { stop = lockPage(); expect(root.classList.contains('tap-top')).toBe(false); expect(window.scrollTo).not.toHaveBeenCalled(); });
  });
  it('visualViewport가 없어도 된다', () => { window.visualViewport = undefined; expect(() => { stop = lockPage(); }).not.toThrow(); expect(screenReport()).toContain('보임 -'); });
});

describe('liftField', () => {
  const box = (top, bottom) => ({ getBoundingClientRect: () => ({ top, bottom }), scrollTop: 100 });
  const run = (top, bottom) => { const s = box(60, 560); liftField(s, box(top, bottom)); return s.scrollTop; };
  it('위쪽에 다 보이면 그대로 둔다', () => { expect(run(60, 260)).toBe(100); });
  it('아래쪽에 있거나 위로 가려졌으면 맨 위로 올린다', () => { expect(run(200, 261)).toBe(228); expect(run(59, 120)).toBe(87); });
});

describe('scrollToTop', () => {
  let el; const calls = () => el.scrollTo.mock.calls.map(([o]) => o.behavior);
  beforeEach(() => { vi.useFakeTimers(); el = document.createElement('div'); el.scrollTop = 500; });
  afterEach(() => vi.useRealTimers());
  it('부드럽게 올라가는 중이면 건드리지 않는다', () => {
    el.scrollTo = vi.fn(() => { const t = setInterval(() => { el.scrollTop = Math.max(0, el.scrollTop - 100); if (!el.scrollTop) clearInterval(t); }, 50); });
    scrollToTop(el); vi.advanceTimersByTime(3000); expect(calls()).toEqual(['smooth']); expect(el.style.overflowY).toBe('');
  });
  it('튕기는 중이라 명령이 무시되면 바로 옮긴다', () => {
    el.scrollTo = vi.fn(({ behavior }) => { if (behavior === 'instant') el.scrollTop = 0; });
    scrollToTop(el); vi.advanceTimersByTime(3000); expect(el.scrollTop).toBe(0); expect(calls()).toEqual(['smooth', 'instant']);
  });
  it('다시 손을 대면 그만둔다', () => {
    el.scrollTo = vi.fn(); scrollToTop(el); vi.advanceTimersByTime(100); el.dispatchEvent(new Event('touchstart')); vi.advanceTimersByTime(3000);
    expect(calls()).toEqual(['smooth']);
  });
  it('이미 맨 위면 아무것도 하지 않는다', () => { el.scrollTop = 0; el.scrollTo = vi.fn(); scrollToTop(el); vi.advanceTimersByTime(500); expect(el.scrollTo).not.toHaveBeenCalled(); });
});
