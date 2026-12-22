import { describe, it, expect } from 'vitest';
import { cleanEdits, mergeNotes, nextVersion, readNote, toChanges, withMark, TITLE_MAX, TEXT_MAX } from '../src/lib/noteEdits.js';

const base = [
  { version: '0.10.0', date: '2026-12-22', title: '열', changes: ['가'], prs: [3] },
  { version: '0.9.1', date: '2026-12-21', title: '구', changes: ['나'], prs: [2] },
];
const note = (over = {}) => ({ version: '0.9.1', date: '2026-12-22', title: '제목', text: '하나\n둘', ...over });
const vers = (l) => l.map((r) => r.version);

describe('겹쳐 보여 주기', () => {
  it('고친 것이 없으면 앱에 든 노트 그대로', () => { expect(mergeNotes(base, {})).toEqual(base); });
  it('고친 버전만 바뀌고 PR 번호는 남는다', () => {
    const l = mergeNotes(base, { '0.9.1': { date: '2026-12-20', title: '새', changes: ['다'] } });
    expect(l[0]).toEqual(base[0]);
    expect(l[1]).toEqual({ version: '0.9.1', date: '2026-12-20', title: '새', changes: ['다'], prs: [2] });
  });
  it('지운 버전은 빠지고, 더한 버전은 숫자 순서에 맞게 들어간다', () => {
    const add = { date: '2026-12-22', title: 't', changes: ['x'] };
    expect(vers(mergeNotes(base, { '0.10.0': { deleted: true }, '0.9.10': add, '0.11.0': add }))).toEqual(['0.11.0', '0.9.10', '0.9.1']);
  });
});

describe('덮어쓰기 표시', () => {
  const marked = [{ ...base[0], overwrite: 'A' }, base[1]];
  const edit = { date: '2026-12-22', title: '관리자', changes: ['x'] };
  const title = (l) => l.find((r) => r.version === '0.10.0')?.title;
  it('표시보다 먼저 고치거나 지운 것은 앱에 든 노트가 이긴다', () => {
    expect(title(mergeNotes(marked, { '0.10.0': edit }))).toBe('열');
    expect(title(mergeNotes(marked, { '0.10.0': { deleted: true } }))).toBe('열');
  });
  it('그 뒤에 다시 고치면 관리자가 이기고, 표시를 바꾸면 한 번 더 덮어쓴다', () => {
    const again = cleanEdits({ '0.10.0': withMark(marked, '0.10.0', edit) });
    expect(title(mergeNotes(marked, again))).toBe('관리자');
    expect(title(mergeNotes([{ ...marked[0], overwrite: 'B' }], again))).toBe('열');
    expect(mergeNotes(marked, { '0.10.0': withMark(marked, '0.10.0', { deleted: true }) }).length).toBe(1);
  });
  it('표시가 없는 버전은 그대로 저장한다', () => { expect(withMark(marked, '0.9.1', edit)).toEqual(edit); expect(withMark(marked, '9.9.9', edit)).toEqual(edit); });
});

describe('저장된 값 거르기', () => {
  it('없거나 모양이 틀리면 빈 것', () => { for (const v of [null, undefined, 'x', [1]]) expect(cleanEdits(v)).toEqual({}); });
  it('형식이 틀린 버전만 버린다', () => {
    expect(cleanEdits({ abc: { deleted: true }, '0.1.0': null, '0.2.0': { changes: 'x' }, '0.3.0': { changes: [] }, '0.4.0': { deleted: true, title: 'a' }, '0.5.0': { title: 'b', date: 'd', changes: [1] } }))
      .toEqual({ '0.4.0': { deleted: true }, '0.5.0': { title: 'b', date: 'd', changes: ['1'] } });
  });
});

describe('적은 내용 확인', () => {
  it('맞으면 줄마다 한 항목으로 나눈다', () => {
    expect(readNote(note())).toEqual({ version: '0.9.1', item: { date: '2026-12-22', title: '제목', changes: ['하나', '둘'] } });
  });
  it('빈 줄과 줄 앞의 번호, 점은 뗀다. 숫자로 시작하는 글은 그대로', () => {
    expect(toChanges(' 1. 가\n\n· 나\n- 다\n2) 라\n3.5배 빨라요\n30일')).toEqual(['가', '나', '다', '라', '3.5배 빨라요', '30일']);
  });
  it('버전 형식이 틀리거나 비면 막는다', () => { for (const v of ['', 'v1', '0.1', '0.1.0.1', '0.1000.0', undefined]) expect(readNote(note({ version: v })).error).toMatch('버전'); });
  it('새 버전이 이미 있으면 막고, 수정은 그대로 된다', () => {
    expect(readNote(note(), { isNew: true, versions: ['0.9.1'] }).error).toMatch('이미');
    expect(readNote(note(), { versions: ['0.9.1'] }).error).toBeUndefined();
  });
  it('날짜, 제목, 내용이 비면 막는다', () => {
    expect(readNote(note({ date: '' })).error).toMatch('날짜');
    expect(readNote(note({ title: '  ' })).error).toMatch('제목');
    expect(readNote(note({ text: '\n · \n' })).error).toMatch('내용');
  });
  it('길이는 한도까지 되고 넘으면 막는다', () => {
    expect(readNote(note({ title: 'a'.repeat(TITLE_MAX), text: 'b'.repeat(TEXT_MAX) })).error).toBeUndefined();
    expect(readNote(note({ title: 'a'.repeat(TITLE_MAX + 1) })).error).toMatch('제목');
    expect(readNote(note({ text: 'b'.repeat(TEXT_MAX + 1) })).error).toMatch('내용');
  });
  it('다음 버전은 끝자리 하나 위', () => { expect(nextVersion('0.9.9')).toBe('0.9.10'); expect(nextVersion()).toBe('0.1.0'); });
});
