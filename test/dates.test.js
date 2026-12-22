import { describe, it, expect } from 'vitest';
import { daysLeft, urgency, formatDday, isValidDateStr, trashDueText, isTrashDue, parseLooseDate, formatDate, formatExpiry, formatDay, DAY_MS, hourLabel } from '../src/lib/dates.js';

const at = (y, m, d, h = 12, mi = 0) => new Date(y, m - 1, d, h, mi);

describe('daysLeft 경계값', () => {
  it('만료 당일은 0, 전날은 1, 다음날은 -1', () => {
    expect(daysLeft('2026-12-23', at(2026, 12, 23, 0, 0))).toBe(0);
    expect(daysLeft('2026-12-23', at(2026, 12, 23, 23, 59))).toBe(0);
    expect(daysLeft('2026-12-23', at(2026, 12, 22, 23, 59))).toBe(1);
    expect(daysLeft('2026-12-23', at(2026, 12, 24, 0, 0))).toBe(-1);
  });
  it('윤년과 월말', () => {
    expect(daysLeft('2028-03-01', at(2028, 2, 28))).toBe(2);
    expect(daysLeft('2027-03-01', at(2027, 2, 28))).toBe(1);
    expect(daysLeft('2027-01-01', at(2026, 12, 31))).toBe(1);
  });
  it('만료일 없음·잘못된 값은 null', () => {
    expect(daysLeft('')).toBeNull();
    expect(daysLeft(undefined)).toBeNull();
    expect(daysLeft('2026-13-01')).toBeNull();
  });
});

describe('urgency / 표시', () => {
  it('3일 이내 urgent, 7일 이내 soon, 그 밖 later, 지남 expired', () => {
    expect(urgency(0)).toBe('urgent');
    expect(urgency(3)).toBe('urgent');
    expect(urgency(4)).toBe('soon');
    expect(urgency(7)).toBe('soon');
    expect(urgency(8)).toBe('later');
    expect(urgency(-1)).toBe('expired');
    expect(urgency(null)).toBe('none');
  });
  it('D-day 문구', () => {
    expect(formatDday(0)).toBe('D-day');
    expect(formatDday(12)).toBe('D-12');
    expect(formatDday(-3)).toBe('기간 지남');
    expect(formatDday(null)).toBe('');
  });
  it('유효기간 문구와 없음', () => {
    expect(formatExpiry('2026-12-23')).toBe('2026.12.23 (수)까지');
    expect(formatExpiry('')).toBe('기한 없음');
    expect(formatExpiry('2027-01-01')).toBe('2027.01.01 (금)까지');
    expect(formatExpiry('2028-02-29')).toBe('2028.02.29 (화)까지');
    expect(formatExpiry('2027-02-29')).toBe('기한 없음');
    expect(formatDate('2026-12-22')).toBe('2026.12.22 (화)');
    expect([formatDate('준비 중'), formatDate(undefined)]).toEqual(['준비 중', '']);
  });
});

describe('날짜 검증', () => {
  it('실제 있는 날짜만 통과', () => {
    expect(isValidDateStr('2028-02-29')).toBe(true);
    expect(isValidDateStr('2027-02-29')).toBe(false);
    expect(isValidDateStr('2026-04-31')).toBe(false);
    expect(isValidDateStr('2026-4-1')).toBe(false);
    expect(isValidDateStr(null)).toBe(false);
  });
  it('느슨한 날짜 읽기', () => {
    expect(parseLooseDate('~2026.12.31 까지')).toBe('2026-12-31');
    expect(parseLooseDate('2026년 12월 23일')).toBe('2026-12-23');
    expect(parseLooseDate('2026.13.40')).toBe('');
    expect(parseLooseDate('없음')).toBe('');
  });
});

describe('휴지통 30일', () => {
  const t0 = Date.UTC(2026, 11, 1);
  it('30일 직전은 대상 아님, 정각부터 대상', () => {
    expect(isTrashDue(t0, t0 + 30 * DAY_MS - 1)).toBe(false);
    expect(isTrashDue(t0, t0 + 30 * DAY_MS)).toBe(true);
    expect(isTrashDue(t0, t0 + 45 * DAY_MS)).toBe(true);
  });
  it('완전히 지워지는 날과 남은 날이 서로 맞는다', () => {
    const at = new Date(2026, 11, 22, 21, 54).getTime();
    const on = (...d) => trashDueText(at, new Date(...d));
    expect(on(2026, 11, 22, 21, 54)).toEqual({ day: '2027.01.21 (목)', left: '30일 남음' });
    expect(on(2026, 11, 23, 0, 0).left).toBe('29일 남음');
    expect(on(2027, 0, 20, 23, 59).left).toBe('1일 남음');
    expect(on(2027, 0, 21, 9, 0).left).toBe('오늘 지워져요');
    expect(on(2027, 0, 25, 9, 0).left).toBe('오늘 지워져요'); // 아직 정리 전인 쿠폰
  });
  it('보낸 시각이 없으면 보여 주지 않는다', () => {
    for (const v of [null, undefined, NaN, 0]) expect(trashDueText(v)).toBeNull();
  });
});

describe('휴지통 날짜 표기', () => {
  it('연.월.일 (요일)', () => { expect(formatDay(new Date(2026, 11, 21, 10).getTime())).toBe('2026.12.21 (월)'); });
  it('값이 없으면 빈 문자열', () => { expect(formatDay(undefined)).toBe(''); expect(formatDay(NaN)).toBe(''); });
});

describe('서울 시각으로 바꾸기', () => {
  it('0~23시가 이 기기 시간대와의 차이만큼 옮겨진다', async () => {
    const { seoulHour } = await import('../src/lib/dates.js');
    const now = new Date('2026-12-22T03:00:00Z');
    const diff = 9 + now.getTimezoneOffset() / 60;
    for (const h of [0, 9, 23]) expect(seoulHour(h, now)).toBe((((h + Math.floor(diff)) % 24) + 24) % 24);
  });
});

describe('hourLabel', () => {
  it('0시와 12시를 구분하고 나머지는 오전·오후로 적는다', () => {
    expect([0, 1, 9, 11, 12, 13, 19, 23].map(hourLabel)).toEqual(['밤 12시', '오전 1시', '오전 9시', '오전 11시', '낮 12시', '오후 1시', '오후 7시', '오후 11시']);
  });
  it('24개가 모두 다르다', () => {
    expect(new Set(Array.from({ length: 24 }, (_, h) => hourLabel(h))).size).toBe(24);
  });
});
