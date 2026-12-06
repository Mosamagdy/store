import { Module } from '@nestjs/common';
import { OrdersModule } from '../modules/orders/orders.module.js';
import { PaymentsModule } from '../modules/payments/payments.module.js';
import { ExpireUnpaidOrdersJob } from './expire-unpaid-orders.job.js';
import { ActivateScheduledProductsJob } from './activate-scheduled-products.job.js';
import { PurgeExpiredTokensJob } from './purge-expired-tokens.job.js';
import { ReconcilePendingPaymentsJob } from './reconcile-pending-payments.job.js';
import { CronLockService } from './cron-lock.service.js';

/**
 * Scheduled housekeeping. Order cancellations always delegate to
 * OrderStatusService (imported via OrdersModule) — jobs never write order
 * status, stock, or coupon usage directly.
 */
@Module({
  imports: [OrdersModule, PaymentsModule],
  providers: [
    CronLockService,
    ExpireUnpaidOrdersJob,
    ActivateScheduledProductsJob,
    PurgeExpiredTokensJob,
    ReconcilePendingPaymentsJob,
  ],
})
export class JobsModule {}
