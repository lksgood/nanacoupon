// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { pinPad } from '../src/lib/pinpad.js';

let root;
beforeEach(() => { document.body.innerHTML = '<div id="lock" hidden></div>'; root = document.getElementById('lock'); });
const down = (k) => root.querySelector(`[data-k="${k}"]`).dispatchEvent(new Event('pointerdown', { bubbles: true, cancelable: true }));
const dotsOn = () => root.querySelectorAll('.pindots i.on').length;

describe('숫자판', () => {
  it('연타해도 누른 숫자가 모두 반영된다(판을 다시 그리지 않아 버튼이 그대로 유지)', async () => {
    let got = null;
    const p = pinPad({ root, title: 't', check: async (pin) => { got = pin; return { ok: true }; } });
    const btn = root.querySelector('[data-k="1"]');
    for (const k of ['1', '2', '3', '4', '5', '6']) down(k);
    expect(root.querySelector('[data-k="1"]')).toBe(btn); // 버튼이 새로 그려지지 않는다
    expect(dotsOn()).toBe(6);
    down('ok');
    expect(await p).toBe('123456');
    expect(got).toBe('123456');
    expect(root.hidden).toBe(true);
  });
  it('최대 자리를 넘는 입력은 무시하고, 지우기는 한 자리씩 지운다', async () => {
    const p = pinPad({ root, title: 't', check: async () => ({ ok: true }) });
    '1234567'.split('').forEach(down);
    expect(dotsOn()).toBe(6);
    down('b'); down('b');
    expect(dotsOn()).toBe(4);
    down('ok');
    expect(await p).toBe('1234');
  });
  it('최소 자리 전에는 확인이 막혀 있고, 틀리면 입력을 비우고 메시지를 보인다', async () => {
    let n = 0;
    const p = pinPad({ root, title: 't', hint: '안내', check: async (pin) => (++n === 1 ? { ok: false, msg: 'PIN이 달라요' } : { ok: true }) });
    '123'.split('').forEach(down);
    expect(root.querySelector('[data-k=ok]').disabled).toBe(true);
    down('ok'); expect(n).toBe(0);
    down('4'); expect(root.querySelector('[data-k=ok]').disabled).toBe(false);
    down('ok');
    await new Promise((r) => setTimeout(r, 0));
    expect(dotsOn()).toBe(0);
    expect(root.querySelector('[data-role=msg]').textContent).toBe('PIN이 달라요');
    '9999'.split('').forEach(down); down('ok');
    expect(await p).toBe('9999');
  });
  it('취소 버튼은 null을 돌려준다', async () => {
    const p = pinPad({ root, title: 't', cancelable: true, check: async () => ({ ok: true }) });
    down('x');
    expect(await p).toBe(null);
  });
  it('pointerdown 뒤 이어지는 click은 두 번 입력되지 않고, 보조 기능 click(detail 0)은 입력된다', async () => {
    const p = pinPad({ root, title: 't', check: async () => ({ ok: true }) });
    down('1');
    root.querySelector('[data-k="1"]').dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    expect(dotsOn()).toBe(1);
    await new Promise((r) => setTimeout(r, 450));
    root.querySelector('[data-k="2"]').dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }));
    expect(dotsOn()).toBe(2);
    '34'.split('').forEach(down); down('ok');
    expect(await p).toBe('1234');
  });
});
