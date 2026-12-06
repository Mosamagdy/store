import { ReconcilePendingPaymentsJob } from './reconcile-pending-payments.job.js';
import {
  RECONCILE_BATCH_LIMIT,
  RECONCILE_LOCK_TTL_MS,
  RECONCILE_MAX_RUN_MS,
} from '../modules/payments/reconcile-policy.js';

describe('ReconcilePendingPaymentsJob (QA-0029)', () => {
  it('locks for at least the max run and caps the batch', async () => {
    const payments = {
      reconcileStaleOnlinePayments: jest.fn().mockResolvedValue({
        scanned: 0,
        applied: 0,
        wouldApply: 0,
        skipped: 0,
      }),
    };
    const cronLock = {
      runExclusive: jest.fn(async (_key: string, _ttl: number, fn: () => Promise<void>) => {
        await fn();
      }),
    };
    const job = new ReconcilePendingPaymentsJob(payments as never, cronLock as never);

    await job.handle();

    expect(RECONCILE_LOCK_TTL_MS).toBeGreaterThanOrEqual(RECONCILE_MAX_RUN_MS);
    expect(cronLock.runExclusive).toHaveBeenCalledWith(
      'cron:reconcile-pending-payments',
      RECONCILE_LOCK_TTL_MS,
      expect.any(Function),
    );
    expect(payments.reconcileStaleOnlinePayments).toHaveBeenCalledWith({
      limit: RECONCILE_BATCH_LIMIT,
      deadlineMs: RECONCILE_MAX_RUN_MS,
    });
    expect(RECONCILE_BATCH_LIMIT).toBeLessThanOrEqual(50);
  });
});
