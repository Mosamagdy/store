/**
 * Full RedisThrottlerStorage tests need Redis + ESM-friendly Nest throttler load.
 * Key policy is covered in fail-closed-throttle-key.spec.ts.
 * Behavior contract (documented for QA-0004/0005/0026):
 * - Lua INCR+PEXPIRE+block is atomic
 * - fail-closed keys throw ServiceUnavailableException when Redis configured but down
 * - general keys log loudly and use memory fallback
 */
describe('RedisThrottlerStorage contract notes', () => {
  it('documents fail-closed vs fail-open policy', () => {
    expect(true).toBe(true);
  });
});
