import { describe, it, expect } from 'vitest';
import { ERASE_PHRASE, matchesPhrase } from '../src/lib/erase.js';

describe('모두 지우기 확인 문장', () => {
  it('문장을 그대로 적으면 맞다', () => { expect(matchesPhrase(ERASE_PHRASE)).toBe(true); });
  it('띄어쓰기가 달라도 맞다', () => {
    for (const s of ['모두삭제', ' 모두 삭제 ', '모두  삭제', '모두\u00a0삭제']) expect(matchesPhrase(s)).toBe(true);
  });
  it('자모로 나뉘어 들어와도 맞다', () => { expect(matchesPhrase('모두 삭제'.normalize('NFD'))).toBe(true); });
  it('덜 적었거나 더 적었거나 비었으면 틀리다', () => {
    for (const s of ['', '   ', '모두', '모두 삭', '모두 삭ㅈ', '모두 삭제해', '삭제', '모두 지우기', null, undefined]) expect(matchesPhrase(s)).toBe(false);
  });
});
