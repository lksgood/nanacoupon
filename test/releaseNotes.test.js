import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseReleases } from '../src/lib/releaseNotes.js';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const notes = JSON.parse(readFileSync(new URL('../release-notes.json', import.meta.url), 'utf8'));

describe('release-notes.json', () => {
  const list = parseReleases(notes);
  it('맨 위 버전이 package.json 버전과 같다', () => {
    expect(list[0].version).toBe(pkg.version);
  });
  it('모든 항목이 v0.x.y 형식이고 모두 읽힌다', () => {
    expect(list.length).toBe(notes.releases.length);
    list.forEach((r) => { expect(r.version).toMatch(/^0\.\d+\.\d+$/); expect(r.changes.length).toBeGreaterThan(0); });
  });
  it('버전이 중복되지 않고 내림차순이다', () => {
    const v = list.map((r) => r.version.split('.').map(Number));
    for (let i = 1; i < v.length; i++) {
      const [a, b] = [v[i - 1], v[i]];
      expect(a[0] * 1e6 + a[1] * 1e3 + a[2]).toBeGreaterThan(b[0] * 1e6 + b[1] * 1e3 + b[2]);
    }
  });
});
describe('parseReleases', () => {
  it('비어 있거나 잘못된 입력은 빈 목록', () => {
    expect(parseReleases(null)).toEqual([]);
    expect(parseReleases({})).toEqual([]);
    expect(parseReleases({ releases: 'x' })).toEqual([]);
  });
  it('형식이 어긋난 항목은 건너뛴다', () => {
    const r = parseReleases({ releases: [{ version: 'abc', changes: [] }, { version: '0.1.0', changes: ['a'] }, { version: '0.2.0' }, null] });
    expect(r.map((x) => x.version)).toEqual(['0.1.0']);
  });
});
