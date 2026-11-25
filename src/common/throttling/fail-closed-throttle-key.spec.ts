import {
  FAIL_CLOSED_PREFIX,
  isFailClosedKey,
  markFailClosedKey,
} from './fail-closed-throttle-key.js';

describe('fail-closed throttle key (QA-0004)', () => {
  it('prefixes and detects fail-closed keys', () => {
    const marked = markFailClosedKey('login-abc');
    expect(marked.startsWith(FAIL_CLOSED_PREFIX)).toBe(true);
    expect(isFailClosedKey(marked)).toBe(true);
    expect(isFailClosedKey('login-abc')).toBe(false);
  });
});
