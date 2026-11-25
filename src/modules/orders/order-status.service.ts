import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  Prisma,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service.js';
import { InvalidStatusTransitionException } from '../../common/exceptions/invalid-status-transition.exception.js';
import {
  canTransition,
  isTerminal,
  stockEffectFor,
} from './order-state-machine.service.js';
import {
  StockReservationService,
  type StockLine,
} from '../inventory/stock-reservation.service.js';
import { CouponRedemptionService } from '../coupons/coupon-redemption.service.js';
import { OfferUsageService } from '../offers/offer-usage.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import {
  NotificationEvents,
  type NotificationEvent,
} from '../notifications/events.js';
import { DomainEventsService } from '../realtime/domain-events.service.js';

export interface OrderActor {
  type: 'ADMIN' | 'CUSTOMER' | 'SYSTEM' | 'JOB';
  id?: string;
}

export interface TransitionOptions {
  note?: string;
  cancelReason?: string;
  /** Set when the caller already performed the status guard in its own tx. */
  expectedFrom?: OrderStatus;
}

const EVENT_BY_STATUS: Partial<Record<OrderStatus, NotificationEvent>> = {
  [OrderStatus.SHIPPING]: NotificationEvents.ORDER_SHIPPED,
  [OrderStatus.DELIVERED]: NotificationEvents.ORDER_DELIVERED,
  [OrderStatus.CANCELLED]: NotificationEvents.ORDER_CANCELLED,
};

type OrderWithItems = Prisma.OrderGetPayload<{ include: { items: true } }>;

/**
 * The single entry point for order status changes. Validates the state
 * machine, applies stock/coupon side effects through their owning services
 * (never mutating stock directly here), writes the append-only history and
 * emits notifications — all inside one transaction guarded by a conditional
 * update on the expected previous status, so concurrent transitions cannot
 * double-apply side effects.
 */
@Injectable()
export class OrderStatusService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly stock: StockReservationService,
    private readonly coupons: CouponRedemptionService,
    private readonly offerUsage: OfferUsageService,
    private readonly notifications: NotificationsService,
    private readonly events: DomainEventsService,
  ) {}

  async transition(
    orderId: string,
    to: OrderStatus,
    actor: OrderActor,
    opts: TransitionOptions = {},
  ): Promise<OrderWithItems> {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: { items: true },
    });
    if (!order) throw new NotFoundException('Order not found');
    return this.applyTransition(order, to, actor, opts);
  }

  /**
   * Transition an order row the caller already loaded. Fast-fails on the
   * snapshot, then re-validates inside the transaction against the live status
   * so a concurrent transition can never smuggle an illegal edge through.
   */
  async applyTransition(
    order: OrderWithItems,
    to: OrderStatus,
    actor: OrderActor,
    opts: TransitionOptions = {},
  ): Promise<OrderWithItems> {
    const from = order.status;
    if (from === to) {
      // Idempotent replay: never re-apply side effects for the same status.
      return order;
    }
    if (!canTransition(from, to)) {
      throw new InvalidStatusTransitionException(from, to);
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const patched = await this.performTransition(tx, order, to, actor, opts);
      await this.logAudit(tx, order.id, order.status, to, actor, opts);
      return patched;
    });

    const event = EVENT_BY_STATUS[to];
    if (event) {
      await this.notifications.emit(event, {
        orderId: order.id,
        orderNumber: order.orderNumber,
        userId: order.userId,
        email: order.guestEmail,
        phone: order.receiverPhone,
      });
    }

    // QA-0058: every successful transition fans out to the admin SSE stream.
    void this.events.publish('order.status_changed', {
      orderId: updated.id,
      orderNumber: updated.orderNumber,
      from,
      status: to,
      actorType: actor.type,
      actorId: actor.id ?? null,
    });

    return updated;
  }

  private async performTransition(
    tx: Prisma.TransactionClient,
    order: OrderWithItems,
    to: OrderStatus,
    actor: OrderActor,
    opts: TransitionOptions,
  ): Promise<OrderWithItems> {
    const expectedFrom = opts.expectedFrom ?? order.status;
    const now = new Date();

    // Authoritative re-read: the snapshot may be stale under concurrency.
    const live = await tx.order.findUniqueOrThrow({
      where: { id: order.id },
      select: {
        id: true,
        status: true,
        paymentMethod: true,
        paymentStatus: true,
      },
    });
    if (live.status !== expectedFrom) {
      if (live.status === to) {
        // Another worker already applied this exact transition — idempotent stop.
        return tx.order.findUniqueOrThrow({
          where: { id: order.id },
          include: { items: true },
        });
      }
      if (!canTransition(live.status, to)) {
        throw new InvalidStatusTransitionException(live.status, to);
      }
    }

    // Conditional update: if another transition won the race we match 0 rows.
    const claimed = await tx.order.updateMany({
      where: { id: order.id, status: live.status },
      data: { status: to },
    });
    if (claimed.count === 0) {
      throw new ConflictException(
        'Order status changed concurrently; please retry',
      );
    }

    const items = await tx.orderItem.findMany({ where: { orderId: order.id } });
    const effective: OrderWithItems = {
      ...order,
      ...live,
      items,
    } as OrderWithItems;

    await this.applyStockEffect(tx, effective, live.status, to);
    await this.applyCouponEffect(tx, effective, to);
    await this.applyOfferEffect(tx, effective, to);
    await this.applyTimestamp(tx, order.id, to, opts, now);
    await this.applyPaymentEffect(tx, effective, to);

    await tx.orderStatusHistory.create({
      data: {
        orderId: order.id,
        from: live.status,
        to,
        actorType: actor.type,
        actorId: actor.id ?? null,
        note: opts.note ?? opts.cancelReason ?? null,
      },
    });

    if (isTerminal(to)) {
      await tx.order.update({
        where: { id: order.id },
        data: { expiresAt: null },
      });
    }

    return tx.order.findUniqueOrThrow({
      where: { id: order.id },
      include: { items: true },
    });
  }

  private async applyStockEffect(
    tx: Prisma.TransactionClient,
    order: OrderWithItems,
    from: OrderStatus,
    to: OrderStatus,
  ): Promise<void> {
    const effect = stockEffectFor(from, to);
    if (effect === 'NONE') return;
    // Gift lines carry stock too, so every item participates in the reversal.
    const lines = this.stockLines(order);
    const ctx = { orderId: order.id, userId: order.userId ?? undefined };
    if (effect === 'DISPATCH') await this.stock.dispatch(tx, lines, ctx);
    if (effect === 'RELEASE') await this.stock.release(tx, lines, ctx);
    if (effect === 'RETURN') await this.stock.returnToStock(tx, lines, ctx);
  }

  private async applyCouponEffect(
    tx: Prisma.TransactionClient,
    order: OrderWithItems,
    to: OrderStatus,
  ): Promise<void> {
    if (to === OrderStatus.CANCELLED || to === OrderStatus.REFUNDED) {
      await this.coupons.release(tx, order.id);
    }
  }

  private async applyOfferEffect(
    tx: Prisma.TransactionClient,
    order: OrderWithItems,
    to: OrderStatus,
  ): Promise<void> {
    if (to === OrderStatus.CANCELLED || to === OrderStatus.REFUNDED) {
      await this.offerUsage.release(tx, order.id);
    }
  }

  private async applyTimestamp(
    tx: Prisma.TransactionClient,
    orderId: string,
    to: OrderStatus,
    opts: TransitionOptions,
    now: Date,
  ): Promise<void> {
    const data: Prisma.OrderUpdateInput = {};
    if (to === OrderStatus.SHIPPING) data.shippedAt = now;
    if (to === OrderStatus.DELIVERED) data.deliveredAt = now;
    if (to === OrderStatus.CANCELLED) {
      data.cancelledAt = now;
      data.cancelReason = opts.cancelReason ?? opts.note ?? null;
    }
    if (Object.keys(data).length > 0) {
      await tx.order.update({ where: { id: orderId }, data });
    }
  }

  /**
   * Money-side effect that belongs to a transition. Two directions:
   *  reaching PREPARING is the confirmation that payment intent is settled.
   *   - COD    → an admin/manual confirm is the moment cash is marked collected,
   *              so the transition itself records it.
   *   - ONLINE → the PaymentsService webhook records the PAID payment row and
   *              order.paymentStatus BEFORE calling this transition, so the
   *              status machine never marks an online order paid on its own.
   *  reaching a terminal CANCELLED/REFUNDED closes the money side the other way.
   * A cancelled order must not keep an open `PENDING` intention: the expiry job
   * already fails them when it cancels, but a buyer or admin cancelling inside
   * the window left the rows open forever — reconciliation would keep counting
   * money that can no longer arrive, and the order looked payable to any report
   * reading `Payment.status`. Same transaction as the status write, so the two
   * can never disagree.
   */
  private async applyPaymentEffect(
    tx: Prisma.TransactionClient,
    order: OrderWithItems,
    to: OrderStatus,
  ): Promise<void> {
    if (to === OrderStatus.PREPARING) {
      if (order.paymentMethod !== PaymentMethod.COD) return;
      if (order.paymentStatus === PaymentStatus.PAID) return;
      const paidAt = new Date();
      await tx.order.update({
        where: { id: order.id },
        data: { paymentStatus: PaymentStatus.PAID },
      });
      await tx.payment.updateMany({
        where: { orderId: order.id, status: PaymentStatus.PENDING },
        data: { status: PaymentStatus.PAID, paidAt },
      });
      return;
    }
    if (to === OrderStatus.CANCELLED || to === OrderStatus.REFUNDED) {
      await tx.payment.updateMany({
        where: { orderId: order.id, status: PaymentStatus.PENDING },
        data: {
          status: PaymentStatus.FAILED,
          failureReason:
            to === OrderStatus.CANCELLED ? 'ORDER_CANCELLED' : 'ORDER_REFUNDED',
        },
      });
    }
  }

  private stockLines(order: OrderWithItems): StockLine[] {
    return order.items
      .filter((i) => i.productId)
      .map((i) => ({
        productId: i.productId as string,
        quantity: i.quantity,
        name: `${i.nameEn} (${i.sku})`,
      }));
  }

  private async logAudit(
    tx: Prisma.TransactionClient,
    orderId: string,
    from: OrderStatus,
    to: OrderStatus,
    actor: OrderActor,
    opts: TransitionOptions,
  ): Promise<void> {
    await tx.auditLog.create({
      data: {
        entity: 'Order',
        entityId: orderId,
        action: 'STATUS_CHANGE',
        before: { status: from },
        after: { status: to, note: opts.note ?? opts.cancelReason ?? null },
        userId:
          actor.type === 'ADMIN' || actor.type === 'CUSTOMER'
            ? (actor.id ?? null)
            : null,
        actorType: actor.type,
      },
    });
  }
}
