// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { createScreenHud, HUD_MS } from '../src/lib/screenHud.js';

const hudEl = () => document.querySelectorAll('#screen-hud');
describe('화면 크기 값 띄우기', () => {
  let hud;
  beforeEach(() => { vi.useFakeTimers(); document.body.innerHTML = '<div id="app"></div>'; window.innerHeight = 800; hud = createScreenHud(); });
  afterEach(() => { hud.show(false); vi.useRealTimers(); });
  it('켜면 하나만 뜨고, 끄면 사라지고 더 재지 않는다', () => {
    hud.show(true); hud.show(true);
    expect(hudEl().length).toBe(1);
    expect(hudEl()[0].textContent).toContain('창 800');
    hud.show(false); hud.show(false);
    expect(hudEl().length).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });
  it('켜지 않으면 아무것도 만들지 않는다', () => { hud.show(false); expect(hudEl().length).toBe(0); expect(vi.getTimerCount()).toBe(0); });
  it('알림 없이 바뀐 값도 다음 차례에 따라온다', () => {
    hud.show(true); window.innerHeight = 700;
    vi.advanceTimersByTime(HUD_MS);
    expect(hudEl()[0].textContent).toContain('창 700');
  });
  it('반 초마다 읽을 때는 재는 칸을 넣지 않고, 크기가 바뀌면 다시 잰다', () => {
    hud.show(true);
    const add = vi.spyOn(document.body, 'appendChild');
    vi.advanceTimersByTime(HUD_MS * 5); expect(add).not.toHaveBeenCalled();
    window.dispatchEvent(new Event('resize')); expect(add).toHaveBeenCalledTimes(1);
    add.mockRestore();
  });
  it('껐다 다시 켤 수 있다', () => { hud.show(true); hud.show(false); hud.show(true); expect(hudEl().length).toBe(1); });
});
describe('화면 크기 값: 앱 연결', () => {
  const read = (f) => readFileSync(`src/${f}`, 'utf8');
  it('관리자이고 앱 화면일 때만 띄운다', () => expect(read('main.js')).toMatch(/screenHud\.show\(state\.gate === 'app' && state\.admin === true && state\.settings\.screenHud === true\)/));
  it('누르기가 뒤로 지나가고 잠금 화면보다 아래에 있다', () => {
    const css = read('app.css'); const rule = css.match(/#screen-hud\{[^}]*\}/)[0]; const z = (r) => Number(r.match(/z-index:(\d+)/)[1]);
    expect(rule).toContain('pointer-events:none');
    expect(z(rule)).toBeLessThan(z(css.match(/^#lock\{[^}]*\}/m)[0]));
  });
});
