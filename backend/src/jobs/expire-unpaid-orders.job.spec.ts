import { OrderStatus, PaymentStatus } from '@prisma/client';
import { ConflictException } from '@nestjs/common';
import { ExpireUnpaidOrdersJob } from './expire-unpaid-orders.job.js';
import { InvalidStatusTransitionException } from '../common/exceptions/invalid-status-transition.exception.js';

const ORDER_SELECT_KEYS = ['id', 'orderNumber', 'status', 'expiresAt'];

function expiredOrder(overrides: Record<string, unknown> = {}) {
  return {
    id: 'order-1',
    orderNumber: 'EX-00001',
    status: OrderStatus.AWAITING_PAYMENT,
    paymentMethod: 'ONLINE',
    paymentStatus: PaymentStatus.PENDING,
    totalCents: 25_000,
    currency: 'EGP',
    expiresAt: new Date(Date.now() - 60_000),
    items: [{ id: 'i1', productId: 'p1', quantity: 2, nameEn: 'Toy', sku: 'EXR-1' }],
    ...overrides,
  };
}

function setup(options: { rows?: Record<string, unknown>[]; loaded?: unknown; applyError?: Error } = {}) {
  const rows = options.rows ?? [expiredOrder()];
  const loaded = options.loaded ?? expiredOrder();

  const order = {
    findMany: jest.fn().mockResolvedValue(rows),
    findUnique: jest.fn().mockResolvedValue(loaded),
    update: jest.fn(),
    updateMany: jest.fn(),
  };
  const payment = { updateMany: jest.fn().mockResolvedValue({ count: 1 }) };
  const prisma = { order, payment } as never;
  const orderStatus = { applyTransition: jest.fn().mockResolvedValue(loaded) };
  if (options.applyError) {
    orderStatus.applyTransition = jest.fn().mockRejectedValue(options.applyError);
  }

  const cronLock = {
    runExclusive: jest.fn(async (_k: string, _ttl: number, fn: () => Promise<void>) => fn()),
  };
  const job = new ExpireUnpaidOrdersJob(
    prisma,
    orderStatus as never,
    cronLock as never,
  );
  return { job, order, payment, orderStatus };
}

describe('ExpireUnpaidOrdersJob', () => {
  it('selects only past-due AWAITING_PAYMENT orders using the (status, expiresAt) index', async () => {
    const { job, order } = setup();
    await job.handle();
    const args = order.findMany.mock.calls[0][0];
    expect(args.where.status).toBe(OrderStatus.AWAITING_PAYMENT);
    expect(args.where.expiresAt.lt).toBeInstanceOf(Date);
    expect(args.where.expiresAt.not).toBeNull();
    expect(Object.keys(args.select).sort()).toEqual([...ORDER_SELECT_KEYS].sort());
  });

  it('cancels ONLY through OrderStatusService with a JOB actor', async () => {
    const { job, orderStatus, order } = setup();
    await job.handle();

    expect(orderStatus.applyTransition).toHaveBeenCalledTimes(1);
    const [orderArg, to, actor, opts] = orderStatus.applyTransition.mock.calls[0];
    expect(orderArg.status).toBe(OrderStatus.AWAITING_PAYMENT);
    expect(to).toBe(OrderStatus.CANCELLED);
    expect(actor).toEqual({ type: 'JOB' });
    expect(opts.expectedFrom).toBe(OrderStatus.AWAITING_PAYMENT);
    expect(opts.cancelReason).toMatch(/expired/i);

    // The single most important guarantee: the job never writes order status.
    expect(order.update).not.toHaveBeenCalled();
    expect(order.updateMany).not.toHaveBeenCalled();
  });

  it('fails the pending provider payment so a late webhook cannot confirm it', async () => {
    const { job, payment } = setup();
    await job.handle();
    expect(payment.updateMany).toHaveBeenCalledWith({
      where: { orderId: 'order-1', status: PaymentStatus.PENDING },
      data: { status: PaymentStatus.FAILED },
    });
  });

  it('does nothing when no order is due', async () => {
    const { job, orderStatus, payment } = setup({ rows: [] });
    await job.handle();
    expect(orderStatus.applyTransition).not.toHaveBeenCalled();
    expect(payment.updateMany).not.toHaveBeenCalled();
  });

  it('skips an order that was paid between the scan and the transition', async () => {
    const { job, orderStatus, payment } = setup({
      loaded: expiredOrder({ status: OrderStatus.PREPARING, paymentStatus: PaymentStatus.PAID }),
    });
    await job.handle();
    expect(orderStatus.applyTransition).not.toHaveBeenCalled();
    expect(payment.updateMany).not.toHaveBeenCalled();
  });

  it('keeps processing the rest of the batch when the state machine rejects one order', async () => {
    const { job, orderStatus } = setup({
      rows: [expiredOrder({ id: 'order-1' }), expiredOrder({ id: 'order-2' })],
      applyError: new InvalidStatusTransitionException(OrderStatus.CANCELLED, OrderStatus.PREPARING),
    });
    await expect(job.handle()).resolves.toBeUndefined();
    expect(orderStatus.applyTransition).toHaveBeenCalledTimes(2);
  });

  it('does not silently swallow unexpected failures (retry-safe, logged)', async () => {
    const { job, orderStatus, payment } = setup({ applyError: new ConflictException('concurrent') });
    await job.handle();
    expect(orderStatus.applyTransition).toHaveBeenCalledTimes(1);
    // A rejected transition must not mark the payment FAILED for a live order.
    expect(payment.updateMany).not.toHaveBeenCalled();
  });
});
