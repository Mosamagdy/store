import { Injectable } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { PaymentsService } from '../modules/payments/payments.service.js';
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
    await this.cronLock.runExclusive(
      'cron:reconcile-pending-payments',
      4 * 60_000,
      () => this.payments.reconcileStaleOnlinePayments(),
    );
  }
}