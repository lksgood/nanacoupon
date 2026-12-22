// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { pinPad } from '../src/lib/pinpad.js';

let root;
beforeEach(() => { document.body.innerHTML = '<div id="lock" hidden></div>'; root = document.getElementById('lock'); });
const down = (k) => root.querySelector(`[data-k="${k}"]`).dispatchEvent(new Event('pointerdown', { bubbles: true, cancelable: true }));
const up = (k, type = 'pointerup') => root.querySelector(`[data-k="${k}"]`).dispatchEvent(new Event(type, { bubbles: true }));
const dotsOn = () => root.querySelectorAll('.pindots i.on').length;

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const msg = () => root.querySelector('[data-role=msg]').textContent;

describe('숫자판(자릿수를 모르는 예전 PIN)', () => {
  it('연타해도 누른 숫자가 모두 반영된다(판을 다시 그리지 않아 버튼이 그대로 유지)', async () => {
    let got = null;
    const p = pinPad({ root, title: 't', check: async (pin, { probe }) => { if (probe) return { ok: false }; got = pin; return { ok: true }; } });
    const btn = root.querySelector('[data-k="1"]');
    for (const k of ['1', '2', '3', '4', '5', '6']) down(k);
    expect(root.querySelector('[data-k="1"]')).toBe(btn); // 버튼이 새로 그려지지 않는다
    expect(dotsOn()).toBe(6);
    expect(await p).toBe('123456');
    expect(got).toBe('123456');
    expect(root.hidden).toBe(true);
  });
  it('4자리에서 맞으면 확인을 누르지 않아도 끝난다', async () => {
    const p = pinPad({ root, title: 't', check: async (pin) => ({ ok: pin === '1234' }) });
    '1234'.split('').forEach(down);
    expect(await p).toBe('1234');
  });
  it('4·5자리에서 안 맞아도 틀렸다고 하지 않고 6자리까지 받는다', async () => {
    const real = [];
    const p = pinPad({ root, title: 't', hint: '안내', check: async (pin, { probe }) => { if (!probe) real.push(pin); return { ok: pin === '123456', msg: 'PIN이 달라요' }; } });
    '12345'.split('').forEach(down); await wait(0);
    expect(dotsOn()).toBe(5); expect(msg()).toBe('안내'); expect(real).toEqual([]);
    down('6');
    expect(await p).toBe('123456');
  });
  it('최소 자리 전에는 확인이 막혀 있고, 확인을 눌러 틀리면 비우고 알린다', async () => {
    const p = pinPad({ root, title: 't', check: async (pin) => ({ ok: pin === '9999', msg: 'PIN이 달라요' }) });
    '123'.split('').forEach(down);
    expect(root.querySelector('[data-k=ok]').disabled).toBe(true);
    down('4'); expect(root.querySelector('[data-k=ok]').disabled).toBe(false);
    down('ok'); await wait(120);
    expect(dotsOn()).toBe(0); expect(msg()).toBe('PIN이 달라요');
    '9999'.split('').forEach(down);
    expect(await p).toBe('9999');
  });
  it('지웠다 다시 눌러 가며 횟수 제한 없이 맞춰 볼 수 없다', async () => {
    let probes = 0;
    pinPad({ root, title: 't', check: async (pin, { probe }) => { if (probe) probes += 1; return { ok: false }; } });
    '1234'.split('').forEach(down);
    for (const k of ['5', '6', '7']) { down('b'); down(k); }
    expect(probes).toBe(1);
  });
  it('쉬는 시간이면 조용히 넘기지 않고 비우고 알린다', async () => {
    pinPad({ root, title: 't', check: async () => ({ ok: false, stop: true, msg: '30초 뒤에' }) });
    '1234'.split('').forEach(down); await wait(0);
    expect(dotsOn()).toBe(0); expect(msg()).toBe('30초 뒤에');
  });
  it('취소 버튼은 null을 돌려준다', async () => {
    const p = pinPad({ root, title: 't', cancelable: true, check: async () => ({ ok: true }) });
    down('x'); up('x');
    expect(await p).toBe(null);
  });
  it('취소는 손을 뗄 때 닫혀서, 그 손가락의 touchstart와 click이 뒤 화면으로 가지 않는다', async () => {
    const behind = document.createElement('button'); let hits = 0; behind.onclick = () => { hits += 1; }; document.body.append(behind);
    const p = pinPad({ root, title: 't', cancelable: true, check: async () => ({ ok: true }) });
    down('x'); expect(root.hidden).toBe(false);
    const ts = new Event('touchstart', { bubbles: true, cancelable: true });
    root.querySelector('[data-k="x"]').dispatchEvent(ts); expect(ts.defaultPrevented).toBe(true);
    up('x'); expect(await p).toBe(null); expect(root.hidden).toBe(true);
    const click = () => behind.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
    click(); expect(hits).toBe(0); // 같은 손가락의 click은 버린다
    behind.dispatchEvent(new Event('pointerdown', { bubbles: true })); click(); expect(hits).toBe(1); // 새로 누르면 바로 된다
  });
  it('취소를 누르다 터치가 끊기면 닫지 않는다', () => {
    pinPad({ root, title: 't', cancelable: true, check: async () => ({ ok: true }) });
    down('x'); up('x', 'pointercancel'); expect(root.hidden).toBe(false);
  });
  it('pointerdown 뒤 이어지는 click은 두 번 입력되지 않고, 보조 기능 click(detail 0)은 입력된다', async () => {
    const p = pinPad({ root, title: 't', check: async () => ({ ok: true }) });
    down('1');
    root.querySelector('[data-k="1"]').dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    expect(dotsOn()).toBe(1);
    await new Promise((r) => setTimeout(r, 450));
    root.querySelector('[data-k="2"]').dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }));
    expect(dotsOn()).toBe(2);
    '34'.split('').forEach(down);
    expect(await p).toBe('1234');
  });
});

describe('숫자판(자릿수를 아는 PIN)', () => {
  for (const good of ['1234', '12345', '123456']) {
    it(`${good.length}자리: 마지막 자리를 누르면 바로 끝나고 확인 버튼이 없다`, async () => {
      let n = 0;
      const p = pinPad({ root, title: 't', length: good.length, check: async (pin) => { n += 1; return { ok: pin === good }; } });
      expect(root.querySelector('[data-k=ok]')).toBe(null);
      expect(root.querySelectorAll('.pindots i').length).toBe(good.length);
      good.slice(0, -1).split('').forEach(down); await wait(120);
      expect(n).toBe(0); expect(root.hidden).toBe(false);
      down(good.at(-1));
      expect(await p).toBe(good); expect(n).toBe(1); expect(root.hidden).toBe(true);
    });
  }
  it('틀리면 풀리지 않고 비운 뒤 다시 누를 수 있다. 검사 중에 더 누른 숫자는 무시한다', async () => {
    let n = 0;
    const p = pinPad({ root, title: 't', length: 4, check: async (pin) => { n += 1; return { ok: pin === '4321', msg: 'PIN이 달라요' }; } });
    '123456'.split('').forEach(down); await wait(120);
    expect(n).toBe(1); expect(root.hidden).toBe(false); expect(dotsOn()).toBe(0); expect(msg()).toBe('PIN이 달라요');
    '4321'.split('').forEach(down);
    expect(await p).toBe('4321');
  });
  it('새 PIN은 4자리와 6자리 중에 고르고, 바꾸면 누르던 숫자를 비운다', async () => {
    const p = pinPad({ root, title: 't', choices: [4, 6], check: async () => ({ ok: true }) });
    expect(root.querySelectorAll('.pindots i').length).toBe(4);
    '12'.split('').forEach(down);
    root.querySelector('[data-len="6"]').dispatchEvent(new Event('pointerdown', { bubbles: true, cancelable: true }));
    expect(root.querySelectorAll('.pindots i').length).toBe(6); expect(dotsOn()).toBe(0);
    '1234'.split('').forEach(down); await wait(120); expect(root.hidden).toBe(false);
    '56'.split('').forEach(down);
    expect(await p).toBe('123456');
  });
});
