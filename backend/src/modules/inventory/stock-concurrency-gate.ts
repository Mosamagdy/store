/**
 * QA-0008 / QA-0016: live stock tests need a throwaway database and Redis.
 * Returns a human-readable skip reason, or null when the stack may run.
 */
export function liveStackSkipReason(
  env: Record<string, string | undefined> = process.env,
): string | null {
  const reasons: string[] = [];
  const url = (env.TEST_DATABASE_URL ?? '').trim();
  if (!url) {
    reasons.push('TEST_DATABASE_URL is unset or does not contain "test"');
  } else {
    try {
      const name = decodeURIComponent(new URL(url).pathname.replace(/^\//, '').split('/')[0] ?? '');
      if (!name.toLowerCase().includes('test')) {
        reasons.push('TEST_DATABASE_URL is unset or does not contain "test"');
      }
    } catch {
      reasons.push('TEST_DATABASE_URL is not a valid connection string');
    }
  }
  if (!(env.REDIS_URL ?? '').trim()) {
    reasons.push('REDIS_URL is missing');
  }
  return reasons.length > 0 ? reasons.join('; ') : null;
}
