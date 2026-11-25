import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service.js';
import type { DashboardPeriodDays } from './dto/dashboard-query.dto.js';

/**
 * Wall-clock timezone for the charts. `Order.createdAt` is stored as a UTC
 * `timestamp(3)` (Prisma writes UTC), but the pharmacist reads "today" and
 * "afternoon peak" in local time, so every bucket boundary is shifted here
 * rather than in the client.
 */
const LOCAL_TIMEZONE = 'Africa/Cairo';

/** Statuses whose money counts as revenue — must match DashboardService. */
const REVENUE_STATUSES = ['PREPARING', 'SHIPPING', 'DELIVERED'] as const;

export interface TrendPoint {
  /** Local calendar day, YYYY-MM-DD. */
  date: string;
  revenueCents: number;
  orders: number;
}

export interface HeatmapCell {
  /** 0 = Sunday, as returned by PostgreSQL `EXTRACT(DOW …)`. */
  weekday: number;
  hour: number;
  orders: number;
}

export interface DashboardTrend {
  periodDays: DashboardPeriodDays;
  timezone: string;
  series: TrendPoint[];
  heatmap: HeatmapCell[];
  peak: { weekday: number; hour: number; orders: number } | null;
}

interface DayRow {
  date: string;
  revenueCents: bigint;
  orders: number;
}

interface HeatRow {
  weekday: number;
  hour: number;
  orders: number;
}

/**
 * Time-series feeds for the dashboard charts. Two aggregate queries, both
 * resolved entirely in SQL.
 *
 * The daily series is built from `generate_series` so days with no orders are
 * returned as zeros: a chart that simply omits them draws a misleading,
 * gappy x-axis. The heatmap returns only non-empty cells and lets the client
 * zero-fill its own 7x24 grid.
 */
@Injectable()
export class DashboardTrendService {
  constructor(private readonly prisma: PrismaService) {}

  async getTrend(days: DashboardPeriodDays): Promise<DashboardTrend> {
    const now = new Date();
    const since = new Date(now.getTime() - (days - 1) * 86_400_000);
    since.setHours(0, 0, 0, 0);

    const [series, heatmap] = await Promise.all([
      this.prisma.$queryRaw<DayRow[]>(Prisma.sql`
        WITH days AS (
          SELECT generate_series(
            DATE_TRUNC('day', ${since.toISOString()}::timestamptz AT TIME ZONE ${LOCAL_TIMEZONE}),
            DATE_TRUNC('day', ${now.toISOString()}::timestamptz AT TIME ZONE ${LOCAL_TIMEZONE}),
            interval '1 day'
          )::date AS day
        )
        SELECT
          TO_CHAR(d.day, 'YYYY-MM-DD')                                    AS date,
          COALESCE(SUM(o."totalCents"), 0)::bigint                        AS "revenueCents",
          COUNT(o.id)::int                                                AS orders
        FROM days d
        LEFT JOIN "Order" o
          ON DATE_TRUNC('day', o."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE ${LOCAL_TIMEZONE})::date = d.day
          AND o.status::text IN (${Prisma.join(REVENUE_STATUSES)})
        GROUP BY d.day
        ORDER BY d.day
      `),
      this.prisma.$queryRaw<HeatRow[]>(Prisma.sql`
        SELECT
          EXTRACT(DOW FROM o."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE ${LOCAL_TIMEZONE})::int AS weekday,
          EXTRACT(HOUR FROM o."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE ${LOCAL_TIMEZONE})::int AS hour,
          COUNT(*)::int                                                                          AS orders
        FROM "Order" o
        WHERE o."createdAt" >= ${since.toISOString()}::timestamptz
        GROUP BY weekday, hour
        ORDER BY weekday, hour
      `),
    ]);

    const peak = heatmap.reduce<HeatRow | null>(
      (best, cell) => (best === null || cell.orders > best.orders ? cell : best),
      null,
    );

    return {
      periodDays: days,
      timezone: LOCAL_TIMEZONE,
      series: series.map((r) => ({
        date: r.date,
        revenueCents: Number(r.revenueCents),
        orders: r.orders,
      })),
      heatmap: heatmap.map((r) => ({
        weekday: r.weekday,
        hour: r.hour,
        orders: r.orders,
      })),
      peak: peak ? { ...peak } : null,
    };
  }
}
