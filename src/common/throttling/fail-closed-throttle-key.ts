/** Keys from auth-sensitive routes are prefixed so Redis outage can fail closed. */
export const FAIL_CLOSED_PREFIX = 'fc:';

export function markFailClosedKey(key: string): string {
  return `${FAIL_CLOSED_PREFIX}${key}`;
}

export function isFailClosedKey(key: string): boolean {
  return key.startsWith(FAIL_CLOSED_PREFIX);
}
