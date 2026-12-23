import { describe, it, expect } from 'vitest';
import { storageText } from '../src/lib/storageText.js';

const MB = 1024 * 1024;
const GB = 1024 * MB;

describe('저장 공간 사용량 글자', () => {
  it('사용량은 MB, 한도는 GB', () => {
    expect(storageText({ usage: 3.25 * MB, quota: 150 * GB })).toBe('3.3MB / 150.0GB');
  });
  it('1GB부터는 사용량도 GB', () => {
    expect(storageText({ usage: 1023.9 * MB, quota: 2 * GB })).toBe('1023.9MB / 2.0GB');
    expect(storageText({ usage: 1023.96 * MB, quota: 2 * GB })).toBe('1.0GB / 2.0GB');
    expect(storageText({ usage: 1.5 * GB, quota: 150 * GB })).toBe('1.5GB / 150.0GB');
  });
  it('값이 없거나 비어 있을 때', () => {
    expect(storageText(undefined)).toBe('확인 중');
    expect(storageText(null)).toBe('확인 중');
    expect(storageText({})).toBe('0.0MB / 0.0GB');
  });
});
