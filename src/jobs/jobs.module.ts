import { Module } from '@nestjs/common';
import { OrdersModule } from '../modules/orders/orders.module.js';
import { ExpireUnpaidOrdersJob } from './expire-unpaid-orders.job.js';
import { ActivateScheduledProductsJob } from './activate-scheduled-products.job.js';
import { PurgeExpiredTokensJob } from './purge-expired-tokens.job.js';

/**
 * Scheduled housekeeping. Order cancellations always delegate to
 * OrderStatusService (imported via OrdersModule) — jobs never write order
 * status, stock, or coupon usage directly.
 */
@Module({
  imports: [OrdersModule],
  providers: [ExpireUnpaidOrdersJob, ActivateScheduledProductsJob, PurgeExpiredTokensJob],
})
export class JobsModule {}
