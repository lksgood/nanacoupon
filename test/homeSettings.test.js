import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');

describe('홈과 설정 화면', () => {
  it('화면 문구에 "가게" 대신 "업체명"을 쓴다', () => {
    const shown = main.split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
    expect(shown).not.toMatch(/가게/);
    expect(shown).toMatch(/업체명/);
  });
  it('즐겨찾기 카드는 업체명, 상품 이름, 유효기간 순이다', () => {
    const card = main.slice(main.indexOf('function favCardHtml'), main.indexOf('function couponBoxHtml'));
    const at = ['class="brand"', 'class="name"', 'class="date"'].map((x) => card.indexOf(x));
    expect(at.every((i) => i > 0)).toBe(true);
    expect(at).toEqual([...at].sort((a, b) => a - b));
  });
  it('버전과 업데이트 노트는 설정 맨 위, 계정보다 앞에 한 번만 있다', () => {
    expect(main.split('data-action="notes"').length).toBe(2);
    expect(main.indexOf('data-action="notes"')).toBeLessThan(main.indexOf('<div class="section-header">계정 / 디바이스</div>'));
  });
  it('앱 관리자 줄은 설정 맨 위에, 관리자일 때만 그린다', () => {
    const settings = main.slice(main.indexOf('function settingsHtml'), main.indexOf('function accountHtml'));
    expect(settings.split('adminSection()').length).toBe(2);
    expect(settings).toContain("${state.admin ? adminSection() : ''}");
    expect(settings.indexOf('adminSection()')).toBeLessThan(settings.indexOf('data-action="notes"'));
  });
  it('계정이 바뀌면 관리자 표시부터 끈다', () => {
    const onUser = main.slice(main.indexOf('async function onUser'), main.indexOf('async function boot'));
    expect(onUser.indexOf('state.admin = false')).toBeGreaterThan(0);
    expect(onUser.indexOf('state.admin = false')).toBeLessThan(onUser.indexOf('await'));
  });
  it('글자 자동 입력은 끄는 설정이 없다(예전에 꺼 둔 값도 읽지 않는다)', () => {
    expect(main).not.toMatch(/ocrOn/);
  });
});
