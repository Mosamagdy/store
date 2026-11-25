import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma, OrderStatus } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service.js';
import { productIdsAtOrBelowOwnThreshold } from '../inventory/stock-state.query.js';
import type { DashboardPeriodDays } from './dto/dashboard-query.dto.js';

/** Money is always integer piastres — never floats. */
export interface DashboardStats {
  periodDays: number;
  revenueCents: number;
  averageOrderValueCents: number;
  revenueTodayCents: number;
  ordersTodayCount: number;
  newCustomersPeriod: number;
  orderCounts: Record<OrderStatus, number>;
  /** SKUs published to the catalogue (`status = LIVE`) — the "active products" card. */
  activeProducts: number;
  /**
   * Every LIVE SKU at or under its own threshold. `lowStockProducts` below is a
   * capped preview list, so a card must never read its length as a count.
   */
  lowStockCount: number;
  /** Of those, the ones that are already empty. */
  outOfStockCount: number;
  /**
   * Change against the previous window of the same length, in percent.
   * `null` means "no baseline to compare with" (previous window was zero),
   * which the UI must render as a dash — not as a fabricated 0%.
   */
  revenueChangePct: number | null;
  ordersChangePct: number | null;
  topProducts: Array<{
    productId: string | null;
    sku: string;
    nameEn: string;
    quantitySold: number;
    revenueCents: number;
  }>;
  lowStockProducts: Array<{
    id: string;
    sku: string;
    nameEn: string;
    availableStock: number;
    lowStockThreshold: number;
  }>;
  generatedAt: string;
}

interface CacheEntry {
  expiresAt: number;
  stats: DashboardStats;
}

const REVENUE_STATUSES: OrderStatus[] = [
  OrderStatus.PREPARING,
  OrderStatus.SHIPPING,
  OrderStatus.DELIVERED,
];

/** How many low-stock rows the dashboard shows; the list itself is decided in SQL. */
const LOW_STOCK_LIST_LIMIT = 20;

/**
 * Percentage change of `current` against the previous window.
 *
 * A zero baseline is not "no change" — dividing by it is undefined — so it is
 * reported as `null` and the card shows a dash instead of inventing 0% or ∞%.
 */
export function changePct(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

/**
 * Admin dashboard aggregations. All money comes from the stored integer
 * order totals (PricingService is the only writer of those), computed with
 * SQL aggregates — no full-table scans into JS. Results are cached in memory
 * per period for DASHBOARD_CACHE_TTL_MS; Redis is not required (REDIS_URL is
 * currently unused by this module, so the cache simply degrades per instance).
 */
@Injectable()
export class DashboardService {
  private readonly cache = new Map<DashboardPeriodDays, CacheEntry>();
  private readonly ttlMs: number;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(ConfigService) config: ConfigService,
  ) {
    this.ttlMs = config.get<number>('cache.dashboardTtlMs') ?? 60_000;
  }

  async getStats(days: DashboardPeriodDays = 30): Promise<DashboardStats> {
    const cached = this.cache.get(days);
    if (cached && cached.expiresAt > Date.now()) return cached.stats;

    const stats = await this.computeStats(days);
    this.cache.set(days, { stats, expiresAt: Date.now() + this.ttlMs });
    return stats;
  }

  private async computeStats(
    days: DashboardPeriodDays,
  ): Promise<DashboardStats> {
    const now = new Date();
    const since = new Date(now.getTime() - days * 86_400_000);
    // The comparison window is the one immediately before `since`, exactly as
    // long, so "change" means what a reader assumes it means.
    const previousSince = new Date(since.getTime() - days * 86_400_000);
    const startOfDay = new Date(now);
    startOfDay.setHours(0, 0, 0, 0);

    const paidWhere: Prisma.OrderWhereInput = {
      status: { in: REVENUE_STATUSES },
      createdAt: { gte: since },
    };
    const previousPaidWhere: Prisma.OrderWhereInput = {
      status: { in: REVENUE_STATUSES },
      createdAt: { gte: previousSince, lt: since },
    };

    const [
      revenueAgg,
      previousAgg,
      todayAgg,
      countGroups,
      newCustomers,
      topProducts,
      liveCount,
      lowStock,
    ] = await Promise.all([
      this.prisma.order.aggregate({
        where: paidWhere,
        _sum: { totalCents: true },
        _count: { _all: true },
      }),
      this.prisma.order.aggregate({
        where: previousPaidWhere,
        _sum: { totalCents: true },
        _count: { _all: true },
      }),
      this.prisma.order.aggregate({
        where: { ...paidWhere, createdAt: { gte: startOfDay } },
        _sum: { totalCents: true },
        _count: { _all: true },
      }),
      this.prisma.order.groupBy({
        by: ['status'],
        where: { createdAt: { gte: since } },
        _count: { _all: true },
      }),
      this.prisma.user.count({
        where: { isGuest: false, role: 'CUSTOMER', createdAt: { gte: since } },
      }),
      this.prisma.orderItem.groupBy({
        by: ['productId', 'sku', 'nameEn'],
        where: { order: paidWhere },
        _sum: { quantity: true, totalCents: true },
        orderBy: { _sum: { quantity: 'desc' } },
        take: 10,
      }),
      this.prisma.product.count({ where: { status: 'LIVE', deletedAt: null } }),
      // Prisma cannot compare two columns, so "low for this product's own threshold"
      // is decided in SQL: a constant ceiling hid bulk items whose threshold is
      // higher (60 on the shelf, threshold 80), and filtering after `take` could
      // drop a genuinely low product from a big catalogue.
      productIdsAtOrBelowOwnThreshold(this.prisma).then(async (lowIds) => {
        // The preview list is capped, so the count is read separately: the card
        // must not claim twenty alerts when the warehouse holds two hundred.
        const [rows, total, empty] = await Promise.all([
          this.prisma.product.findMany({
            where: { status: 'LIVE', deletedAt: null, id: { in: lowIds } },
            select: {
              id: true,
              sku: true,
              nameEn: true,
              availableStock: true,
              lowStockThreshold: true,
            },
            orderBy: { availableStock: 'asc' },
            take: LOW_STOCK_LIST_LIMIT,
          }),
          this.prisma.product.count({
            where: { status: 'LIVE', deletedAt: null, id: { in: lowIds } },
          }),
          this.prisma.product.count({
            where: {
              status: 'LIVE',
              deletedAt: null,
              id: { in: lowIds },
              availableStock: { lte: 0 },
            },
          }),
        ]);
        return { rows, total, empty };
      }),
    ]);

    const orderCounts = this.emptyOrderCounts();
    for (const group of countGroups) {
      orderCounts[group.status] = group._count._all;
    }

    const revenueCents = revenueAgg._sum.totalCents ?? 0;
    const orderCount = revenueAgg._count._all;

    return {
      periodDays: days,
      revenueCents,
      averageOrderValueCents:
        orderCount === 0 ? 0 : Math.round(revenueCents / orderCount),
      revenueTodayCents: todayAgg._sum.totalCents ?? 0,
      ordersTodayCount: todayAgg._count._all,
      newCustomersPeriod: newCustomers,
      orderCounts,
      activeProducts: liveCount,
      lowStockCount: lowStock.total,
      outOfStockCount: lowStock.empty,
      revenueChangePct: changePct(revenueCents, previousAgg._sum.totalCents ?? 0),
      ordersChangePct: changePct(orderCount, previousAgg._count._all),
      topProducts: topProducts.map((row) => ({
        productId: row.productId,
        sku: row.sku,
        nameEn: row.nameEn,
        quantitySold: row._sum.quantity ?? 0,
        revenueCents: row._sum.totalCents ?? 0,
      })),
      lowStockProducts: lowStock.rows.map((p) => ({
        id: p.id,
        sku: p.sku,
        nameEn: p.nameEn,
        availableStock: p.availableStock,
        lowStockThreshold: p.lowStockThreshold,
      })),
      generatedAt: now.toISOString(),
    };
  }

  private emptyOrderCounts(): Record<OrderStatus, number> {
    const counts = {} as Record<OrderStatus, number>;
    for (const status of Object.values(OrderStatus)) counts[status] = 0;
    return counts;
  }
}
