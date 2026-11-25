import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { OrderStatus, PaymentStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { OrderStatusService } from '../modules/orders/order-status.service.js';
import { InvalidStatusTransitionException } from '../common/exceptions/invalid-status-transition.exception.js';
import { CronLockService } from './cron-lock.service.js';

const EXPIRED_ORDER_SELECT = {
  id: true,
  orderNumber: true,
  status: true,
  expiresAt: true,
} satisfies Prisma.OrderSelect;

/**
 * Every minute: cancel online orders that are still AWAITING_PAYMENT past
 * their payment deadline. Cancellation ALWAYS goes through OrderStatusService
 * (state machine + stock release + coupon release + history + notification),
 * never through a direct status write. Pending provider payments are marked
 * FAILED so a late webhook finds no PENDING row to confirm.
 */
@Injectable()
export class ExpireUnpaidOrdersJob {
  private readonly logger = new Logger(ExpireUnpaidOrdersJob.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly orderStatus: OrderStatusService,
    private readonly cronLock: CronLockService,
  ) {}

  @Interval(60_000)
  async handle(): Promise<void> {
    await this.cronLock.runExclusive('cron:expire-unpaid-orders', 55_000, () =>
      this.run(),
    );
  }

  private async run(): Promise<void> {
    const now = new Date();
    const expired = await this.prisma.order.findMany({
      where: {
        status: OrderStatus.AWAITING_PAYMENT,
        expiresAt: { not: null, lt: now },
      },
      select: EXPIRED_ORDER_SELECT,
      take: 100,
      orderBy: { expiresAt: 'asc' },
    });
    if (expired.length === 0) return;

    for (const snap of expired) {
      try {
        // Reload with items: applyTransition needs the lines for stock release.
        const order = await this.prisma.order.findUnique({
          where: { id: snap.id },
          include: { items: true },
        });
        if (!order || order.status !== OrderStatus.AWAITING_PAYMENT) continue;

        await this.orderStatus.applyTransition(
          order,
          OrderStatus.CANCELLED,
          { type: 'JOB' },
          {
            cancelReason: 'Payment window expired',
            expectedFrom: OrderStatus.AWAITING_PAYMENT,
          },
        );
        await this.prisma.payment.updateMany({
          where: { orderId: snap.id, status: PaymentStatus.PENDING },
          data: { status: PaymentStatus.FAILED },
        });
        this.logger.log(`Expired unpaid order ${order.orderNumber}`);
      } catch (err) {
        if (err instanceof InvalidStatusTransitionException) {
          // State machine rejected the edge (e.g. paid concurrently) — correct, keep going.
          continue;
        }
        // Never swallow unexpectedly: a stuck order must be visible in logs.
        this.logger.error(
          `Failed to expire order ${snap.id}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
  }
}
