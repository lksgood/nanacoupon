import { describe, it, expect } from 'vitest';
import { joinChunks } from '../src/lib/chunks.js';

// v0.8까지 앱이 쓰던 나누기(그때 올린 조각과 같은 모양을 만들어 본다)
const CHUNK_BYTES = 700 * 1024;

function splitChunks(bytes, size = CHUNK_BYTES) {
  if (!(bytes instanceof Uint8Array)) throw new TypeError('Uint8Array가 필요해요');
  if (size < 1) throw new RangeError('조각 크기가 잘못됐어요');
  const out = [];
  for (let off = 0; off < bytes.length; off += size) out.push(bytes.subarray(off, off + size));
  return out.length ? out : [new Uint8Array(0)];
}


const bytes = (n) => Uint8Array.from({ length: n }, (_, i) => i % 251);
const toRows = (parts) => parts.map((data, i) => ({ i, n: parts.length, data }));

describe('이미지 조각 나누기·합치기', () => {
  it('조각 크기 안에 들어가면 1조각, 넘으면 여러 조각', () => {
    expect(splitChunks(bytes(10), 100).length).toBe(1);
    expect(splitChunks(bytes(100), 100).length).toBe(1);
    expect(splitChunks(bytes(101), 100).length).toBe(2);
    expect(splitChunks(bytes(1000), 100).length).toBe(10);
  });
  it('나눴다 합치면 원본과 같다(경계 크기 포함)', () => {
    for (const n of [1, 99, 100, 101, 250, CHUNK_BYTES, CHUNK_BYTES + 1, CHUNK_BYTES * 3 + 7]) {
      const src = bytes(n);
      expect(joinChunks(toRows(splitChunks(src, n > 1000 ? CHUNK_BYTES : 100)))).toEqual(src);
    }
  });
  it('조각이 순서가 섞여 와도 맞춘다', () => {
    const src = bytes(350);
    const rows = toRows(splitChunks(src, 100)).reverse();
    expect(joinChunks(rows)).toEqual(src);
  });
  it('빈 데이터도 1조각으로 다뤄진다', () => {
    const parts = splitChunks(new Uint8Array(0), 100);
    expect(parts.length).toBe(1);
    expect(joinChunks(toRows(parts)).length).toBe(0);
  });
  it('조각이 빠지면 오류(손상된 이미지를 만들지 않는다)', () => {
    const rows = toRows(splitChunks(bytes(350), 100));
    rows.splice(1, 1);
    expect(() => joinChunks(rows)).toThrow(/모자라요/);
    expect(() => joinChunks([])).toThrow();
  });
  it('잘못된 입력은 거부', () => {
    expect(() => splitChunks('abc', 100)).toThrow(TypeError);
    expect(() => splitChunks(bytes(5), 0)).toThrow(RangeError);
  });
  it('한 조각은 Firestore 문서 한도(1MB)보다 충분히 작다', () => {
    expect(CHUNK_BYTES).toBeLessThan(1024 * 1024 - 1024);
  });
});
