import { describe, it, expect } from 'vitest';
import { planSync, toRemote } from '../src/lib/sync.js';

const c = (id, updatedAt, extra = {}) => ({ id, updatedAt, dirty: 0, ...extra });

describe('planSync', () => {
  it('서버에만 있으면 받고, 기기에만 있으면 올린다', () => {
    const r = planSync([c('a', 1)], [c('b', 1)]);
    expect(r.pull.map((x) => x.id)).toEqual(['b']);
    expect(r.push.map((x) => x.id)).toEqual(['a']);
  });
  it('더 나중에 바뀐 쪽이 이긴다', () => {
    const r = planSync([c('a', 5), c('b', 1)], [c('a', 3), c('b', 9)]);
    expect(r.push.map((x) => x.id)).toEqual(['a']);
    expect(r.pull.map((x) => x.id)).toEqual(['b']);
  });
  it('같으면 가만히 두지만 dirty면 올린다', () => {
    expect(planSync([c('a', 3)], [c('a', 3)])).toEqual({ pull: [], push: [], drop: [] });
    expect(planSync([c('a', 3, { dirty: 1 })], [c('a', 3)]).push.length).toBe(1);
  });
  it('둘 다 비어 있어도 안전', () => {
    expect(planSync([], [])).toEqual({ pull: [], push: [], drop: [] });
  });
  it('삭제 기록(purged)도 일반 레코드처럼 전파된다', () => {
    const r = planSync([c('a', 1)], [c('a', 2, { purged: true })]);
    expect(r.pull[0].purged).toBe(true);
  });
  it('처음 로그인: 양쪽 데이터를 합친다(삭제·덮어쓰기 없음)', () => {
    const r = planSync([c('l1', 1), c('l2', 1)], [c('r1', 1), c('r2', 1)]);
    expect(r.pull.length + r.push.length).toBe(4);
  });
});

describe('planSync: 바뀐 것만 읽었을 때와 정리된 삭제 기록', () => {
  const ids = (r) => [r.pull, r.push, r.drop].map((x) => x.map((y) => y.id).join());
  const local = [c('clean', 1), c('dirty', 1, { dirty: 1 }), c('gone', 1, { purged: true }), c('goneDirty', 1, { purged: true, dirty: 1 })];
  it('바뀐 것만 읽었으면 서버 결과에 없는 쿠폰은 못 올린 변경만 올린다', () => {
    expect(ids(planSync(local, [], { full: false, tidied: true }))).toEqual(['', 'dirty,goneDirty', '']);
  });
  it('전부 읽었고 정리된 적이 없으면 사라진 쿠폰을 다시 올린다', () => {
    expect(ids(planSync(local, []))).toEqual(['', 'clean,dirty,goneDirty', 'gone']);
  });
  it('전부 읽었고 정리됐으면 못 올린 변경이 없는 쿠폰만 지운다', () => {
    expect(ids(planSync(local, [], { tidied: true }))).toEqual(['', 'dirty,goneDirty', 'clean,gone']);
  });
});

describe('toRemote', () => {
  it('dirty와 undefined는 빼고 보낸다', () => {
    expect(toRemote({ id: 'a', dirty: 1, x: undefined, y: 2, n: null })).toEqual({ id: 'a', y: 2, n: null });
  });
});
