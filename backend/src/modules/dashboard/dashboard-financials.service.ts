import { Injectable } from '@nestjs/common';
import { OrderStatus, PaymentStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service.js';
import type { FinancialsQueryDto } from './dto/financials-query.dto.js';

/** Statuses whose money is revenue — deliberately the same set DashboardService counts. */
const REVENUE_STATUSES: OrderStatus[] = [
  OrderStatus.PREPARING,
  OrderStatus.SHIPPING,
  OrderStatus.DELIVERED,
];

export interface FinancialsReport {
  /** The window the numbers were taken over; `null` means "unbounded". */
  range: { from: string | null; to: string | null };
  /**
   * Money for orders that actually earn (`REVENUE_STATUSES`). Cancelled and
   * refunded orders are excluded on purpose: their totals were snapshots taken
   * before the reversal and adding them would inflate the sales figure.
   */
  revenue: {
    statuses: OrderStatus[];
    ordersCount: number;
    grossCents: number;
    discountCents: number;
    shippingCents: number;
    netCents: number;
    averageOrderValueCents: number;
  };
  /** Every order created in the window, whatever became of it — the ledger view. */
  orders: {
    total: number;
    byStatus: Record<OrderStatus, number>;
    byPaymentStatus: Record<PaymentStatus, number>;
  };
  generatedAt: string;
}

/**
 * Period financial aggregates for the reports page. One `order.aggregate` for
 * the money plus two `groupBy`s for the counts: PostgreSQL does the summing, so
 * the answer is the same whether the store holds 100 orders or 100,000 — the
 * page cannot be limited to the rows it happens to have loaded.
 */
@Injectable()
export class DashboardFinancialsService {
  constructor(private readonly prisma: PrismaService) {}

  async getFinancials(query: FinancialsQueryDto = {}): Promise<FinancialsReport> {
    const from = query.from ?? null;
    const to = query.to ?? null;
    const createdAt: Prisma.DateTimeFilter = {};
    if (from) createdAt.gte = from;
    if (to) createdAt.lte = to;
    const hasWindow = from !== null || to !== null;

    const revenueWhere: Prisma.OrderWhereInput = {
      status: { in: REVENUE_STATUSES },
      ...(hasWindow ? { createdAt } : {}),
    };
    const allWhere: Prisma.OrderWhereInput = hasWindow ? { createdAt } : {};

    const [money, statusGroups, paymentGroups] = await Promise.all([
      this.prisma.order.aggregate({
        where: revenueWhere,
        _sum: {
          subtotalCents: true,
          discountTotalCents: true,
          shippingCents: true,
          totalCents: true,
        },
        _count: { _all: true },
      }),
      this.prisma.order.groupBy({
        by: ['status'],
        where: allWhere,
        _count: { _all: true },
      }),
      this.prisma.order.groupBy({
        by: ['paymentStatus'],
        where: allWhere,
        _count: { _all: true },
      }),
    ]);

    const byStatus = emptyCounts(Object.values(OrderStatus)) as Record<
      OrderStatus,
      number
    >;
    const byPaymentStatus = emptyCounts(Object.values(PaymentStatus)) as Record<
      PaymentStatus,
      number
    >;
    let total = 0;
    for (const group of statusGroups) {
      byStatus[group.status as OrderStatus] = group._count._all;
      total += group._count._all;
    }
    for (const group of paymentGroups) {
      byPaymentStatus[group.paymentStatus as PaymentStatus] = group._count._all;
    }

    const netCents = money._sum.totalCents ?? 0;
    const ordersCount = money._count._all;

    return {
      range: { from, to },
      revenue: {
        statuses: REVENUE_STATUSES,
        ordersCount,
        grossCents: money._sum.subtotalCents ?? 0,
        discountCents: money._sum.discountTotalCents ?? 0,
        shippingCents: money._sum.shippingCents ?? 0,
        netCents,
        // Zero orders has no average; the UI shows a dash rather than "0 EGP",
        // which would read as "cheap baskets" instead of "no sales yet".
        averageOrderValueCents:
          ordersCount === 0 ? 0 : Math.round(netCents / ordersCount),
      },
      orders: { total, byStatus, byPaymentStatus },
      generatedAt: new Date().toISOString(),
    };
  }
}

function emptyCounts<T extends string>(values: T[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const value of values) counts[value] = 0;
  return counts;
}
