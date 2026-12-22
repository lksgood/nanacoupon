import 'fake-indexeddb/auto';
import { describe, it, expect, vi } from 'vitest';
import { refreshAdmin, rememberedAdmin, ADMIN_CHECK_MS } from '../src/lib/admin.js';
import { clearLocalData } from '../src/lib/db.js';

const says = (v) => vi.fn(async () => v);
const fails = () => vi.fn(async () => { throw new Error('offline'); });

describe('앱 관리자 기억', () => {
  it('물어본 적이 없으면 관리자가 아니다', async () => { expect(await rememberedAdmin('a0')).toBe(false); });
  it('한 번 확인하면 30일 동안 서버에 다시 묻지 않는다', async () => {
    const ask = says(true);
    expect(await refreshAdmin('a1', ask, { now: 1000 })).toBe(true);
    expect(await refreshAdmin('a1', ask, { now: 999 + ADMIN_CHECK_MS, recheck: true })).toBe(true);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(await rememberedAdmin('a1')).toBe(true);
  });
  it('30일이 되면 다시 묻고, 관리자에서 빠졌으면 숨긴다', async () => {
    await refreshAdmin('a2', says(true), { now: 1000 });
    expect(await refreshAdmin('a2', says(false), { now: 1000 + ADMIN_CHECK_MS })).toBe(false);
    expect(await rememberedAdmin('a2')).toBe(false);
  });
  it('관리자가 아니면 평소에는 묻지 않고, 지금 동기화를 누르면 다시 묻는다', async () => {
    await refreshAdmin('a3', says(false), { now: 1000 });
    const ask = says(true);
    expect(await refreshAdmin('a3', ask, { now: 2000 })).toBe(false);
    expect(ask).not.toHaveBeenCalled();
    expect(await refreshAdmin('a3', ask, { now: 2000, recheck: true })).toBe(true);
  });
  it('확인하지 못하면 기억한 값을 쓰고, 처음이면 관리자가 아니다', async () => {
    expect(await refreshAdmin('a4', fails(), { now: 1000 })).toBe(false);
    expect(await refreshAdmin('a4', says(true), { now: 1000 })).toBe(true); // 실패는 기억하지 않는다
    expect(await refreshAdmin('a4', fails(), { now: 1000 + ADMIN_CHECK_MS })).toBe(true);
  });
  it('true가 아닌 답은 관리자로 보지 않는다', async () => { expect(await refreshAdmin('a5', says('yes'))).toBe(false); });
  it('다른 계정에는 이어지지 않고, 폰을 비우면 잊는다', async () => {
    await refreshAdmin('a6', says(true));
    expect(await rememberedAdmin('b6')).toBe(false);
    await clearLocalData();
    expect(await rememberedAdmin('a6')).toBe(false);
  });
});
