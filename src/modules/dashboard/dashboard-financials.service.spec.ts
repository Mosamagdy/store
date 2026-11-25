import { OrderStatus, PaymentStatus } from '@prisma/client';
import { DashboardFinancialsService } from './dashboard-financials.service.js';

/** What `order.aggregate` answers when the store has three paid-out orders. */
const MONEY = {
  _sum: {
    subtotalCents: 120_000,
    discountTotalCents: 15_000,
    shippingCents: 3_000,
    totalCents: 108_000,
  },
  _count: { _all: 3 },
};

const STATUS_GROUPS = [
  { status: OrderStatus.DELIVERED, _count: { _all: 2 } },
  { status: OrderStatus.PREPARING, _count: { _all: 1 } },
  { status: OrderStatus.CANCELLED, _count: { _all: 4 } },
];

const PAYMENT_GROUPS = [
  { paymentStatus: PaymentStatus.PAID, _count: { _all: 5 } },
  { paymentStatus: PaymentStatus.PENDING, _count: { _all: 2 } },
];

function setup(
  money: unknown = MONEY,
  statusGroups: unknown = STATUS_GROUPS,
  paymentGroups: unknown = PAYMENT_GROUPS,
) {
  const order = {
    aggregate: jest.fn().mockResolvedValue(money),
    groupBy: jest.fn((args: { by: string[]; where?: unknown }) =>
      Promise.resolve(args.by[0] === 'status' ? statusGroups : paymentGroups),
    ),
  };
  const prisma = { order } as never;
  return { service: new DashboardFinancialsService(prisma), order };
}

describe('DashboardFinancialsService', () => {
  it('adds up money in whole piastres and never returns a float', async () => {
    const { service } = setup();
    const report = await service.getFinancials({});

    const amounts = [
      report.revenue.grossCents,
      report.revenue.discountCents,
      report.revenue.shippingCents,
      report.revenue.netCents,
      report.revenue.averageOrderValueCents,
    ];
    for (const value of amounts) {
      expect(Number.isInteger(value)).toBe(true);
    }
  });

  it('counts revenue only for orders that actually earn', async () => {
    const { service, order } = setup();
    await service.getFinancials({});

    const args = order.aggregate.mock.calls[0][0] as {
      where: { status: { in: OrderStatus[] } };
    };
    expect(args.where.status.in).toEqual([
      OrderStatus.PREPARING,
      OrderStatus.SHIPPING,
      OrderStatus.DELIVERED,
    ]);
    // Cancelled rows carry a frozen total; summing it would inflate sales.
    expect(args.where.status.in).not.toContain(OrderStatus.CANCELLED);
    expect(args.where.status.in).not.toContain(OrderStatus.REFUNDED);
  });

  it('lists every status in the window, so "0 cancelled" is a fact and not an omission', async () => {
    const { service } = setup();
    const report = await service.getFinancials({});

    expect(report.orders.byStatus).toEqual({
      AWAITING_PAYMENT: 0,
      PREPARING: 1,
      SHIPPING: 0,
      DELIVERED: 2,
      CANCELLED: 4,
      REFUNDED: 0,
    });
    expect(report.orders.byPaymentStatus).toEqual({
      PENDING: 2,
      PAID: 5,
      FAILED: 0,
    });
    // The ledger total is the whole window, not the revenue subset.
    expect(report.orders.total).toBe(7);
    expect(report.revenue.ordersCount).toBe(3);
  });

  it('asks the database for the window instead of trimming rows afterwards', async () => {
    const { service, order } = setup();
    const report = await service.getFinancials({
      from: '2026-11-01T00:00:00.000Z',
      to: '2026-11-08T23:59:59.999Z',
    });

    expect(report.range).toEqual({
      from: '2026-11-01T00:00:00.000Z',
      to: '2026-11-08T23:59:59.999Z',
    });
    const [moneyCall, statusCall, paymentCall] = [
      order.aggregate.mock.calls[0][0],
      order.groupBy.mock.calls[0][0],
      order.groupBy.mock.calls[1][0],
    ] as Array<{ where: { createdAt?: Record<string, unknown> } }>;
    for (const call of [moneyCall, statusCall, paymentCall]) {
      expect(call.where.createdAt).toEqual({
        gte: '2026-11-01T00:00:00.000Z',
        lte: '2026-11-08T23:59:59.999Z',
      });
    }
  });

  it('leaves "all periods" genuinely unbounded rather than inventing a start date', async () => {
    const { service, order } = setup();
    const report = await service.getFinancials({});

    expect(report.range).toEqual({ from: null, to: null });
    expect(order.aggregate.mock.calls[0][0]).not.toHaveProperty('where.createdAt');
    expect(order.groupBy.mock.calls[0][0].where).toEqual({});
  });

  it('divides the window by the orders it counted', async () => {
    const { service } = setup();
    const report = await service.getFinancials({});

    expect(report.revenue.averageOrderValueCents).toBe(36_000); // 108000 / 3
  });

  it('reports an empty window as zero orders and zero money, not as NaN', async () => {
    const { service } = setup(
      {
        _sum: {
          subtotalCents: null,
          discountTotalCents: null,
          shippingCents: null,
          totalCents: null,
        },
        _count: { _all: 0 },
      },
      [],
      [],
    );
    const report = await service.getFinancials({ from: '2026-11-09T00:00:00.000Z' });

    expect(report.revenue.netCents).toBe(0);
    expect(report.revenue.grossCents).toBe(0);
    expect(report.revenue.averageOrderValueCents).toBe(0);
    expect(report.orders.total).toBe(0);
    expect(report.revenue.ordersCount).toBe(0);
  });

  it('keeps one bound when the admin gives only the other', async () => {
    const { service, order } = setup();
    await service.getFinancials({ from: '2026-11-01T00:00:00.000Z' });

    expect(order.aggregate.mock.calls[0][0].where.createdAt).toEqual({
      gte: '2026-11-01T00:00:00.000Z',
    });
  });
});
