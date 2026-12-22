import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

// 작고 흐려서 안 보인다는 사용자 요청(v0.22.0)이 되돌아가지 않게 지킨다
const read = (f) => readFileSync(`src/${f}`, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const tokens = read('tokens.css');
const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
const color = (name) => tokens.match(new RegExp(`--${name}:(#[0-9A-Fa-f]{6})`))[1];

describe('글자 크기와 색', () => {
  it('크기 토큰은 가장 작은 것도 15px 이상이다', () => {
    const sizes = [...tokens.matchAll(/--fs-[a-z0-9]+:(\d+)px/g)].map((m) => Number(m[1]));
    expect(sizes.length).toBeGreaterThan(5);
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(15);
  });
  it('크기를 직접 적은 글자는 큰 숫자와 관리자용 화면 크기 값뿐이다', () => {
    const css = (tokens + read('app.css')).replace(/#screen-hud\{[^}]*\}/, '');
    const small = [...css.matchAll(/font(?:-size)?:(?:400 )?(\d+)px/g)].map((m) => Number(m[1])).filter((n) => n < 22);
    expect(small).toEqual([]);
  });
  it('기간이 지난 쿠폰의 회색 상자에서도 글자가 잘 보인다', () => {
    expect(contrast(color('ink'), color('box-gray'))).toBeGreaterThan(10);
  });
  it('보조 글자와 예시 글자도 흰 칸과 배경에서 잘 보인다', () => {
    ['FFFFFF', color('bg').slice(1)].forEach((bg) => {
      ['label-secondary', 'label-tertiary'].forEach((n) => expect(contrast(color(n), `#${bg}`)).toBeGreaterThan(10));
      expect(contrast(color('placeholder'), `#${bg}`)).toBeGreaterThan(4.5);
    });
  });
});
