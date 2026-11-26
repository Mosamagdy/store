import { Injectable } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { PaymentsService } from '../modules/payments/payments.service.js';
import {
  RECONCILE_BATCH_LIMIT,
  RECONCILE_LOCK_TTL_MS,
  RECONCILE_MAX_RUN_MS,
} from '../modules/payments/reconcile-policy.js';
import { CronLockService } from './cron-lock.service.js';

/** Every 5 minutes: poll Paymob for stale PENDING attempts (missed webhooks). */
@Injectable()
export class ReconcilePendingPaymentsJob {
  constructor(
    private readonly payments: PaymentsService,
    private readonly cronLock: CronLockService,
  ) {}

  @Interval(5 * 60_000)
  async handle(): Promise<void> {
    // QA-0029: lock outlives the bounded body so a slow provider cannot overlap
    // a second instance. The body stops at RECONCILE_MAX_RUN_MS, under this TTL.
    await this.cronLock.runExclusive(
      'cron:reconcile-pending-payments',
      RECONCILE_LOCK_TTL_MS,
      () =>
        this.payments.reconcileStaleOnlinePayments({
          limit: RECONCILE_BATCH_LIMIT,
          deadlineMs: RECONCILE_MAX_RUN_MS,
        }),
    );
  }
}
