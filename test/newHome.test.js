import { describe, it, expect } from 'vitest';
import { NEW_HOME, isOldHome } from '../src/lib/newHome.js';

describe('옛 주소 안내', () => {
  it('옛 주소에서만 안내한다', () => {
    expect(isOldHome('lksgood.github.io')).toBe(true);
    for (const h of [new URL(NEW_HOME).hostname, 'nanacoupon.firebaseapp.com', 'localhost', '127.0.0.1', '', undefined]) expect(isOldHome(h)).toBe(false);
  });
});
