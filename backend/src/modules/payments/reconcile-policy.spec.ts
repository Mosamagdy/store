import {
  RECONCILE_LOCK_TTL_MS,
  RECONCILE_MAX_RUN_MS,
  isReconcileDryRun,
} from './reconcile-policy.js';

describe('isReconcileDryRun (QA-0009)', () => {
  it('defaults to dry-run outside production', () => {
    expect(isReconcileDryRun({ NODE_ENV: 'development' })).toBe(true);
    expect(isReconcileDryRun({ NODE_ENV: 'test' })).toBe(true);
    expect(isReconcileDryRun({})).toBe(true);
  });

  it('defaults to apply in production', () => {
    expect(isReconcileDryRun({ NODE_ENV: 'production' })).toBe(false);
  });

  it('honours RECONCILE_DRY_RUN over the environment default', () => {
    expect(
      isReconcileDryRun({ NODE_ENV: 'production', RECONCILE_DRY_RUN: 'true' }),
    ).toBe(true);
    expect(
      isReconcileDryRun({ NODE_ENV: 'development', RECONCILE_DRY_RUN: 'false' }),
    ).toBe(false);
    expect(
      isReconcileDryRun({ NODE_ENV: 'production', RECONCILE_DRY_RUN: '0' }),
    ).toBe(false);
  });

  it('accepts PAYMOB_RECONCILE_DRY_RUN as an alias', () => {
    expect(
      isReconcileDryRun({ NODE_ENV: 'production', PAYMOB_RECONCILE_DRY_RUN: '1' }),
    ).toBe(true);
  });
});

describe('reconcile lock budget (QA-0029)', () => {
  it('keeps the lock TTL at least as long as the max run', () => {
    expect(RECONCILE_LOCK_TTL_MS).toBeGreaterThanOrEqual(RECONCILE_MAX_RUN_MS);
  });
});
