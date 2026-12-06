import { OrderStatus, PaymentMethod, PaymentStatus } from '@prisma/client';
import { InvalidStatusTransitionException } from '../../common/exceptions/invalid-status-transition.exception.js';
import { OrderStatusService } from './order-status.service.js';

const ORDER_ID = '3f2504e0-4f89-11d3-9a0c-0305e82c1234';

interface OrderOverrides {
  [key: string]: unknown;
}

function orderWithItems(
  overrides: OrderOverrides = {},
): Record<string, unknown> {
  return {
    id: ORDER_ID,
    orderNumber: 'EX-00001',
    status: OrderStatus.AWAITING_PAYMENT,
    paymentMethod: PaymentMethod.ONLINE,
    paymentStatus: PaymentStatus.PENDING,
    userId: 'user-1',
    guestEmail: null,
    receiverPhone: '+201000000000',
    expiresAt: new Date(Date.now() + 600_000),
    items: [
      {
        id: 'item-1',
        productId: 'p-1',
        quantity: 2,
        nameEn: 'Toy',
        nameAr: 'لعبة',
        sku: 'EXR-1',
        isGift: false,
      },
    ],
    ...overrides,
  };
}

/**
 * Builds the service over a single fake transaction client, so every assertion
 * is about the writes the transition actually issued inside that transaction.
 */
function setup(order: Record<string, unknown>) {
  const tx = {
    order: {
      findUniqueOrThrow: jest.fn().mockResolvedValue(order),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      update: jest.fn().mockResolvedValue(order),
    },
    orderItem: { findMany: jest.fn().mockResolvedValue(order.items) },
    payment: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    orderStatusHistory: { create: jest.fn().mockResolvedValue({}) },
    auditLog: { create: jest.fn().mockResolvedValue({}) },
  };
  const prisma = {
    $transaction: jest.fn((cb: (t: typeof tx) => Promise<unknown>) => cb(tx)),
    order: { findUnique: jest.fn().mockResolvedValue(order) },
  };
  const stock = {
    dispatch: jest.fn().mockResolvedValue(undefined),
    release: jest.fn().mockResolvedValue(undefined),
    returnToStock: jest.fn().mockResolvedValue(undefined),
  };
  const coupons = { release: jest.fn().mockResolvedValue(undefined) };
  const offerUsage = { release: jest.fn().mockResolvedValue(undefined) };
  const notifications = { emit: jest.fn().mockResolvedValue(undefined) };
  const events = { publish: jest.fn().mockResolvedValue(undefined) };
  const service = new OrderStatusService(
    prisma as never,
    stock as never,
    coupons as never,
    offerUsage as never,
    notifications as never,
    events as never,
  );
  return { service, tx, prisma, stock, coupons, offerUsage, notifications, events };
}

const ADMIN = { type: 'ADMIN' as const, id: 'admin-1' };

describe('OrderStatusService', () => {
  describe('transition guards', () => {
    it('refuses an illegal edge before writing anything', async () => {
      const { service, prisma } = setup(
        orderWithItems({ status: OrderStatus.CANCELLED }),
      );
      await expect(
        service.transition(ORDER_ID, OrderStatus.PREPARING, ADMIN),
      ).rejects.toBeInstanceOf(InvalidStatusTransitionException);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('treats a repeated status as an idempotent no-op', async () => {
      const { service, prisma, events } = setup(orderWithItems());
      const result = await service.transition(
        ORDER_ID,
        OrderStatus.AWAITING_PAYMENT,
        ADMIN,
      );
      expect(result).toMatchObject({ status: OrderStatus.AWAITING_PAYMENT });
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(events.publish).not.toHaveBeenCalled();
    });

    it('QA-0058: publishes order.status_changed after a successful transition', async () => {
      const { service, events } = setup(orderWithItems());
      await service.transition(ORDER_ID, OrderStatus.PREPARING, ADMIN);
      expect(events.publish).toHaveBeenCalledWith(
        'order.status_changed',
        expect.objectContaining({
          orderId: ORDER_ID,
          status: OrderStatus.PREPARING,
          from: OrderStatus.AWAITING_PAYMENT,
        }),
      );
    });
  });

  describe('money effects that belong to a transition', () => {
    it('marks a cash order paid when it is accepted', async () => {
      const { service, tx } = setup(
        orderWithItems({ paymentMethod: PaymentMethod.COD }),
      );
      await service.transition(ORDER_ID, OrderStatus.PREPARING, ADMIN);

      expect(tx.order.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ paymentStatus: PaymentStatus.PAID }),
        }),
      );
      expect(tx.payment.updateMany).toHaveBeenCalledWith({
        where: { orderId: ORDER_ID, status: PaymentStatus.PENDING },
        data: expect.objectContaining({ status: PaymentStatus.PAID }),
      });
    });

    it('never marks an online order paid — that is the webhook’s job', async () => {
      const { service, tx } = setup(
        orderWithItems({ paymentMethod: PaymentMethod.ONLINE }),
      );
      await service.transition(ORDER_ID, OrderStatus.PREPARING, ADMIN);

      expect(tx.order.update).not.toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ paymentStatus: PaymentStatus.PAID }),
        }),
      );
      expect(tx.payment.updateMany).not.toHaveBeenCalled();
    });

    it('closes the open payment intentions when the order is cancelled', async () => {
      const { service, tx } = setup(orderWithItems());
      await service.transition(ORDER_ID, OrderStatus.CANCELLED, ADMIN);

      expect(tx.payment.updateMany).toHaveBeenCalledWith({
        where: { orderId: ORDER_ID, status: PaymentStatus.PENDING },
        data: {
          status: PaymentStatus.FAILED,
          failureReason: 'ORDER_CANCELLED',
        },
      });
    });

    it('closes them the same way on a refund', async () => {
      const { service, tx } = setup(
        orderWithItems({ status: OrderStatus.DELIVERED }),
      );
      await service.transition(ORDER_ID, OrderStatus.REFUNDED, ADMIN);

      expect(tx.payment.updateMany).toHaveBeenCalledWith({
        where: { orderId: ORDER_ID, status: PaymentStatus.PENDING },
        data: { status: PaymentStatus.FAILED, failureReason: 'ORDER_REFUNDED' },
      });
    });

    it('does not touch the order payment status when cancelling', async () => {
      const { service, tx } = setup(orderWithItems());
      await service.transition(ORDER_ID, OrderStatus.CANCELLED, ADMIN);

      expect(tx.order.update).not.toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ paymentStatus: expect.anything() }),
        }),
      );
    });
  });

  describe('side effects and bookkeeping', () => {
    it('releases reserved stock, coupon, and offer usage when cancelling before dispatch', async () => {
      const { service, stock, coupons, offerUsage } = setup(orderWithItems());
      await service.transition(ORDER_ID, OrderStatus.CANCELLED, ADMIN);

      expect(stock.release).toHaveBeenCalledWith(
        expect.anything(),
        [{ productId: 'p-1', quantity: 2, name: 'Toy (EXR-1)' }],
        { orderId: ORDER_ID, userId: 'user-1' },
      );
      expect(coupons.release).toHaveBeenCalledWith(expect.anything(), ORDER_ID);
      expect(offerUsage.release).toHaveBeenCalledWith(expect.anything(), ORDER_ID);
    });

    it('clears the payment deadline once the order is terminal', async () => {
      const { service, tx } = setup(orderWithItems());
      await service.transition(ORDER_ID, OrderStatus.CANCELLED, ADMIN);

      expect(tx.order.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ expiresAt: null }),
        }),
      );
    });

    it('writes the history edge and the audit row inside the transaction', async () => {
      const { service, tx } = setup(orderWithItems());
      await service.transition(ORDER_ID, OrderStatus.PREPARING, ADMIN, {
        note: 'accepted',
      });

      expect(tx.orderStatusHistory.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          orderId: ORDER_ID,
          from: OrderStatus.AWAITING_PAYMENT,
          to: OrderStatus.PREPARING,
          actorType: 'ADMIN',
          actorId: 'admin-1',
        }),
      });
      expect(tx.auditLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          entity: 'Order',
          action: 'STATUS_CHANGE',
          actorType: 'ADMIN',
        }),
      });
    });

    it('stops without effects when a concurrent worker already made the same move', async () => {
      const { service, tx, stock } = setup(orderWithItems());
      // The live row inside the transaction has already moved to PREPARING.
      tx.order.findUniqueOrThrow.mockResolvedValue(
        orderWithItems({ status: OrderStatus.PREPARING }),
      );

      const result = await service.transition(
        ORDER_ID,
        OrderStatus.PREPARING,
        ADMIN,
      );

      expect(result).toMatchObject({ status: OrderStatus.PREPARING });
      expect(tx.order.updateMany).not.toHaveBeenCalled();
      expect(stock.dispatch).not.toHaveBeenCalled();
    });
  });
});
