import { describe, it, expect } from 'vitest';
import { localParts, daysBetween, messageFor } from '../functions/notify.js';

const KST = 'Asia/Seoul';
// 2026-12-21 09:00 KST = 2026-12-21 00:00 UTC
const at9 = new Date('2026-12-21T00:00:00Z');
const dev = { hour: 9, threshold: 3, timeZone: KST };
const c = (id, expiryDate, extra = {}) => ({ id, productName: `쿠폰${id}`, expiryDate, status: 'active', ...extra });

describe('현지 시각', () => {
  it('서울 기준 시와 날짜', () => { expect(localParts(at9, KST)).toEqual({ hour: 9, date: '2026-12-21' }); });
  it('날짜 경계: UTC 15시는 서울 다음 날 0시', () => {
    expect(localParts(new Date('2026-12-20T15:00:00Z'), KST)).toEqual({ hour: 0, date: '2026-12-21' });
  });
  it('모르는 시간대는 서울로', () => { expect(localParts(at9, 'Nowhere/Land').hour).toBe(9); });
});

describe('날짜 차이', () => {
  it('월말·윤년', () => {
    expect(daysBetween('2028-02-28', '2028-03-01')).toBe(2);
    expect(daysBetween('2026-12-31', '2027-01-01')).toBe(1);
  });
});

describe('알림 문구', () => {
  it('알림 시각이 아니면 보내지 않음', () => { expect(messageFor(dev, [c(1, '2026-12-21')], new Date('2026-12-21T01:00:00Z'))).toBeNull(); });
  it('만료 당일', () => {
    const m = messageFor(dev, [c(1, '2026-12-21')], at9);
    expect(m.body).toContain('오늘 끝나요: 쿠폰1'); expect(m.couponId).toBe('1');
  });
  it('기준일(3일 뒤)에 맞는 쿠폰', () => {
    const m = messageFor(dev, [c(2, '2026-12-24')], at9);
    expect(m.body).toContain('3일 뒤 끝나요: 쿠폰2');
  });
  it('기준일 전후 하루는 보내지 않음(경계)', () => {
    expect(messageFor(dev, [c(1, '2026-12-23'), c(2, '2026-12-25')], at9)).toBeNull();
  });
  it('이미 지난 쿠폰, 휴지통 쿠폰, 만료일 없는 쿠폰은 제외', () => {
    expect(messageFor(dev, [c(1, '2026-12-20'), c(2, '2026-12-21', { status: 'trashed' }), c(3, '')], at9)).toBeNull();
  });
  it('여러 개면 외 N개로 묶고 상세 이동은 걸지 않음', () => {
    const m = messageFor(dev, [c(1, '2026-12-21'), c(2, '2026-12-21'), c(3, '2026-12-24')], at9);
    expect(m.body).toContain('쿠폰1 외 1개'); expect(m.body).toContain('3일 뒤'); expect(m.couponId).toBe('');
  });
  it('기준일 0이면 당일 알림만', () => {
    expect(messageFor({ ...dev, threshold: 0 }, [c(1, '2026-12-24')], at9)).toBeNull();
    expect(messageFor({ ...dev, threshold: 0 }, [c(1, '2026-12-21')], at9)).not.toBeNull();
  });
  it('이름이 비어 있으면 대체 문구', () => {
    expect(messageFor(dev, [{ id: 'x', productName: '', expiryDate: '2026-12-21', status: 'active' }], at9).body).toContain('이름 없는 쿠폰');
  });
});
