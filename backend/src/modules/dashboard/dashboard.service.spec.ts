import { OrderStatus } from '@prisma/client';
import type { ConfigService } from '@nestjs/config';
import { DashboardService, changePct } from './dashboard.service.js';

const TTL = 60_000;

const CURRENT = { _sum: { totalCents: 123_456 }, _count: { _all: 7 } };
const PREVIOUS = { _sum: { totalCents: 100_000 }, _count: { _all: 5 } };
const TODAY = { _sum: { totalCents: 10_000 }, _count: { _all: 2 } };

/**
 * Three `order.aggregate` calls now hit the mock — the window, the previous
 * window and today — so the fake answers them by reading the query it was given
 * instead of returning one shape for all three. A window that carries `lt` is
 * the previous period; a window starting inside the last 24h is today.
 */
function answerAggregate(args: {
  where: { createdAt: Record<string, unknown>; status?: { in: OrderStatus[] } };
}) {
  const range = args.where.createdAt as { gte: Date; lt?: Date };
  if (range.lt) return Promise.resolve(PREVIOUS);
  if (range.gte.getTime() > Date.now() - 86_400_000) return Promise.resolve(TODAY);
  return Promise.resolve(CURRENT);
}

function setup() {
  // Persistent (not Once) stubs: the cache tests compute twice.
  const order = {
    aggregate: jest.fn(answerAggregate),
    groupBy: jest.fn().mockResolvedValue([
      { status: OrderStatus.PREPARING, _count: { _all: 3 } },
      { status: OrderStatus.DELIVERED, _count: { _all: 4 } },
    ]),
  };
  const orderItem = {
    groupBy: jest.fn().mockResolvedValue([
      {
        productId: 'p1',
        sku: 'EXR-1',
        nameEn: 'Toy',
        _sum: { quantity: 12, totalCents: 54_000 },
      },
    ]),
  };
  const user = { count: jest.fn().mockResolvedValue(5) };
  const product = {
    findMany: jest.fn().mockResolvedValue([
      {
        id: 'p1',
        sku: 'EXR-1',
        nameEn: 'Toy',
        availableStock: 2,
        lowStockThreshold: 5,
      },
      {
        id: 'p2',
        sku: 'EXR-2',
        nameEn: 'Other',
        availableStock: 60,
        lowStockThreshold: 80,
      },
    ]),
    // Three different counts are asked for; each is recognised by its own where.
    count: jest.fn((args?: { where?: Record<string, unknown> }) => {
      const where = (args?.where ?? {}) as {
        availableStock?: { lte: number };
        id?: { in: string[] };
      };
      if (where.availableStock?.lte === 0) return Promise.resolve(1);
      if (where.id?.in) return Promise.resolve(2);
      return Promise.resolve(11);
    }),
  };
  // The "which products are low" rule is a column-to-column comparison, so it is
  // answered by SQL; the service only asks for those ids and lists what comes back.
  const $queryRaw = jest.fn().mockResolvedValue([{ id: 'p1' }, { id: 'p2' }]);
  const prisma = { order, orderItem, user, product, $queryRaw } as never;
  const config = {
    get: (key: string) => (key === 'cache.dashboardTtlMs' ? TTL : undefined),
  };
  const service = new DashboardService(
    prisma,
    config as unknown as ConfigService,
  );
  return { service, order, orderItem, user, product };
}

describe('DashboardService', () => {
  it('reports integer piastres and never a float for money', async () => {
    const { service } = setup();
    const stats = await service.getStats(30);
    for (const value of [
      stats.revenueCents,
      stats.averageOrderValueCents,
      stats.revenueTodayCents,
      ...stats.topProducts.map((p) => p.revenueCents),
    ]) {
      expect(Number.isInteger(value)).toBe(true);
    }
    expect(stats.revenueCents).toBe(123_456);
    // 123456 / 7 = 17636.57 -> rounded to an integer minor unit.
    expect(stats.averageOrderValueCents).toBe(17_637);
  });

  it('counts only fulfilable orders as revenue (cancelled/refunded excluded)', async () => {
    const { service, order } = setup();
    await service.getStats(30);
    const paidWhere = order.aggregate.mock.calls[0][0].where;
    expect(paidWhere.status?.in).toEqual([
      OrderStatus.PREPARING,
      OrderStatus.SHIPPING,
      OrderStatus.DELIVERED,
    ]);
    expect(paidWhere.status?.in).not.toContain(OrderStatus.CANCELLED);
    expect(paidWhere.status?.in).not.toContain(OrderStatus.REFUNDED);
  });

  it('aggregates in the database instead of loading rows into memory', async () => {
    const { service, order, orderItem, product } = setup();
    await service.getStats(30);
    // window + previous window + today
    expect(order.aggregate).toHaveBeenCalledTimes(3);
    expect(order.groupBy).toBeDefined();
    expect(orderItem.groupBy).toHaveBeenCalledTimes(1);
    // No findMany over the orders/order-items tables.
    expect(
      (order as unknown as { findMany?: unknown }).findMany,
    ).toBeUndefined();
    expect(product.findMany).toHaveBeenCalledTimes(1);
  });

  it('fills every order status bucket, zero included', async () => {
    const { service } = setup();
    const stats = await service.getStats(30);
    expect(stats.orderCounts[OrderStatus.PREPARING]).toBe(3);
    expect(stats.orderCounts[OrderStatus.DELIVERED]).toBe(4);
    expect(stats.orderCounts[OrderStatus.AWAITING_PAYMENT]).toBe(0);
    expect(stats.orderCounts[OrderStatus.REFUNDED]).toBe(0);
  });

  it('asks the database which products are low, instead of a constant ceiling', async () => {
    const { service, product } = setup();
    const stats = await service.getStats(30);

    // 60 units against a threshold of 80 is low. A ceiling of "availableStock <= 50"
    // hid it from the dashboard while the inventory KPI and both alert lists showed it.
    expect(product.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { status: 'LIVE', deletedAt: null, id: { in: ['p1', 'p2'] } },
        take: 20,
        orderBy: { availableStock: 'asc' },
      }),
    );
    expect(stats.lowStockProducts.map((p) => p.sku)).toEqual([
      'EXR-1',
      'EXR-2',
    ]);
  });

  it('lists exactly what the query matched — nothing is filtered out afterwards', async () => {
    // The old shape filtered in memory *after* `take`, so a matching product could be
    // cut off the page. Now the limit is an honest cap on the matching set.
    const many = Array.from({ length: 20 }, (_, i) => ({
      id: `p${i}`,
      sku: `EXR-${i}`,
      nameEn: `Toy ${i}`,
      availableStock: i,
      lowStockThreshold: 80,
    }));
    const { service, product } = setup();
    product.findMany.mockResolvedValue(many);

    const stats = await service.getStats(30);

    expect(stats.lowStockProducts).toHaveLength(20);
    expect(stats.lowStockProducts[19].availableStock).toBe(19);
  });

  it('reports the alert count from SQL, not from the capped preview list', async () => {
    // Regression: the card used to show `lowStockProducts.length`, which can never
    // exceed the 20-row preview — two hundred low SKUs were announced as twenty.
    const many = Array.from({ length: 20 }, (_, i) => ({
      id: `p${i}`,
      sku: `EXR-${i}`,
      nameEn: `Toy ${i}`,
      availableStock: i,
      lowStockThreshold: 80,
    }));
    const { service, product } = setup();
    product.findMany.mockResolvedValue(many);
    product.count.mockImplementation((args?: { where?: Record<string, unknown> }) => {
      const where = (args?.where ?? {}) as {
        availableStock?: { lte: number };
        id?: { in: string[] };
      };
      if (where.availableStock?.lte === 0) return Promise.resolve(70);
      if (where.id?.in) return Promise.resolve(200);
      return Promise.resolve(11);
    });

    const stats = await service.getStats(30);

    expect(stats.lowStockCount).toBe(200);
    expect(stats.outOfStockCount).toBe(70);
    expect(stats.lowStockProducts).toHaveLength(20);
  });

  it('publishes the live SKU count so the catalogue card has a source', async () => {
    const { service, product } = setup();
    const stats = await service.getStats(30);
    expect(stats.activeProducts).toBe(11);
    expect(product.count).toHaveBeenCalledWith({
      where: { status: 'LIVE', deletedAt: null },
    });
  });

  it('measures change against the previous window of the same length', async () => {
    const { service, order } = setup();
    const stats = await service.getStats(30);
    const previous = order.aggregate.mock.calls.find(
      (call: any[]) => call[0].where.createdAt.lt,
    );
    expect(previous).toBeDefined();
    expect(previous![0].where.createdAt.lt).toBeInstanceOf(Date);
    // 123456 vs 100000 -> +23.456% reported to one decimal.
    expect(stats.revenueChangePct).toBe(23.5);
    // 7 orders vs 5 -> +40%.
    expect(stats.ordersChangePct).toBe(40);
  });

  it('serves the cached result within the TTL without re-querying', async () => {
    const { service, order } = setup();
    await service.getStats(30);
    const callsAfterFirst = order.aggregate.mock.calls.length;
    const second = await service.getStats(30);
    expect(order.aggregate.mock.calls.length).toBe(callsAfterFirst);
    expect(second.revenueCents).toBe(123_456);
  });

  it('keeps separate cache entries per period', async () => {
    const { service, order } = setup();
    await service.getStats(30);
    await service.getStats(7);
    expect(order.aggregate.mock.calls.length).toBeGreaterThan(3);
  });
});

describe('changePct', () => {
  it('is null rather than a division by zero when there is no baseline', () => {
    // A brand-new shop did not sell anything last month: "+0%" would read as
    // "flat", and "Infinity%" would read as garbage. Neither is the truth.
    expect(changePct(500, 0)).toBeNull();
    expect(changePct(0, 0)).toBeNull();
  });

  it('keeps a fall negative and a true zero at zero', () => {
    expect(changePct(50_000, 100_000)).toBe(-50);
    expect(changePct(100_000, 100_000)).toBe(0);
  });

  it('rounds to one decimal so the UI never shows a float artefact', () => {
    expect(changePct(100_001, 100_000)).toBe(0);
    // 3 vs 7 = -57.142857% -> -57.1, one decimal, negative preserved.
    expect(changePct(3, 7)).toBe(-57.1);
  });
});
