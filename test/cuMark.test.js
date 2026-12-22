import { describe, it, expect } from 'vitest';
import sharp from 'sharp';
import { isCuMark, issuerLine, markCu } from '../src/lib/cuMark.js';

const C = 'M34 13 A14 14 0 1 0 34 31'; const U = 'M46 7 V24 A11 11 0 0 0 68 24 V7';
const G = 'M34 13 A14 14 0 1 0 38 24 H26'; const O = 'M24 8 A14 14 0 1 0 24.1 8Z'; const FOUR = 'M60 37 V8 L46 28 H68';
async function draw(d, { scale = 1, ink = '#222', bg = '#fff' } = {}) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 44" width="${80 * scale}" height="${44 * scale}"><rect width="80" height="44" fill="${bg}"/><path d="${d}" fill="none" stroke="${ink}" stroke-width="3.5"/></svg>`;
  const { data, info } = await sharp(Buffer.from(svg)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

describe('교환처 칸의 CU 글자 모양', () => {
  it.each([[0.6], [1], [2.5]])('크기가 달라도 알아본다: %s배', async (scale) => expect(isCuMark(await draw(C + U, { scale }))).toBe(true));
  it('어두운 바탕에 밝은 글자도 알아본다', async () => expect(isCuMark(await draw(C + U, { ink: '#eee', bg: '#111' }))).toBe(true));
  it.each([['GU', G + U], ['OU', O + U], ['C4', C + FOUR], ['04', O + FOUR], ['C', C], ['U', U], ['UU', `${U}M6 7 V24 A11 11 0 0 0 28 24 V7`], ['빈 칸', '']])('다른 글자는 아니다: %s', async (_, d) => {
    expect(isCuMark(await draw(d))).toBe(false);
  });
});

const word = (text, x0, x1) => ({ text, bbox: { x0, x1, y0: 100, y1: 126 } });
const blocks = (...words) => [{ paragraphs: [{ lines: [{ text: words.map((w) => w.text).join(' '), words }] }] }];
describe('교환처 줄', () => {
  it('값이 있는 자리를 여백까지 잡는다', () => {
    expect(issuerLine(blocks(word('교', 10, 30), word('환', 32, 50), word('처', 52, 70), word('[어리', 660, 698)))).toEqual({ left: 647, top: 87, width: 64, height: 52 });
  });
  it('값이 없거나 교환처가 없으면 없다', () => {
    expect(issuerLine(blocks(word('교환처', 10, 70)))).toBe(null);
    expect(issuerLine(blocks(word('유효기간', 10, 70), word('2026', 600, 700)))).toBe(null);
    expect(issuerLine(null)).toBe(null);
  });
  it('잘못 읽은 값을 CU로 바꾸고 다른 줄은 그대로 둔다', () => {
    expect(markCu('모바일 상품권 5,000원\n교환처      [어리\n유효기간 2026년')).toBe('모바일 상품권 5,000원\n교환처   CU\n유효기간 2026년');
  });
});
