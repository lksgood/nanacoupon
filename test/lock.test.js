import { describe, it, expect } from 'vitest';
import { isValidPin, newSalt, hashPin, verifyPin, shouldLock, cooldownLeft, MAX_TRIES, COOLDOWN_MS } from '../src/lib/lock.js';

describe('PIN 형식', () => {
  it('4~6자리 숫자만 통과', () => {
    for (const ok of ['1234', '12345', '123456', '0000']) expect(isValidPin(ok)).toBe(true);
  });
  it('짧거나 길거나 숫자가 아니면 거부', () => {
    for (const bad of ['', '123', '1234567', 'abcd', '12 34', '12.4', null, undefined, 1234]) expect(isValidPin(bad)).toBe(false);
  });
});

describe('PIN 해시', () => {
  it('맞는 PIN은 통과, 틀린 PIN은 거부', async () => {
    const salt = newSalt(); const h = await hashPin('4821', salt);
    expect(await verifyPin('4821', salt, h)).toBe(true);
    expect(await verifyPin('4822', salt, h)).toBe(false);
  });
  it('해시에 PIN이 그대로 들어 있지 않고, 소금이 다르면 해시도 다르다', async () => {
    const a = await hashPin('4821', newSalt()); const b = await hashPin('4821', newSalt());
    expect(a).not.toContain('4821'); expect(a).not.toBe(b);
  });
  it('형식이 틀린 입력이나 저장값이 없으면 거부', async () => {
    const salt = newSalt(); const h = await hashPin('1234', salt);
    expect(await verifyPin('12', salt, h)).toBe(false);
    expect(await verifyPin('1234', '', h)).toBe(false);
    expect(await verifyPin('1234', salt, '')).toBe(false);
  });
});

describe('잠글 시점', () => {
  it('지연 0이면 나갔다 오면 바로 잠금', () => { expect(shouldLock(1000, 1000, 0)).toBe(true); });
  it('지연 경계: 직전은 안 잠그고 정각부터 잠금', () => {
    expect(shouldLock(0, 60000 - 1, 60)).toBe(false);
    expect(shouldLock(0, 60000, 60)).toBe(true);
  });
  it('나간 기록이 없으면 잠그지 않음', () => { expect(shouldLock(null, 99999, 0)).toBe(false); });
});

describe('틀린 횟수 제한', () => {
  it('한도 전에는 막지 않음', () => { expect(cooldownLeft(MAX_TRIES - 1, 0, 1)).toBe(0); });
  it('한도에 닿으면 쉬는 시간만큼 막고, 지나면 풀림', () => {
    expect(cooldownLeft(MAX_TRIES, 1000, 1000 + 10)).toBe(COOLDOWN_MS - 10);
    expect(cooldownLeft(MAX_TRIES, 1000, 1000 + COOLDOWN_MS)).toBe(0);
  });
});
