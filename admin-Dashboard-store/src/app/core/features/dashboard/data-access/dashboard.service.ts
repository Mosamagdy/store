import { Injectable, computed, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, catchError, finalize, forkJoin, map, of } from 'rxjs';
import { environment } from '../../../../../environments/environment';
import { LedgerEntry } from '../../../models/interfaces/inventory.interface';
import { OPEN_ORDER_STATUSES } from '../../../services/order-status.rules';
import { queryParams } from '../../../shared/utils/query-params';

/** The three windows the API publishes (`DashboardQueryDto` rejects anything else). */
export type DashboardPeriod = 7 | 30 | 90;

/** `GET /admin/dashboard` — mirrored field for field, money in integer piastres. */
export interface DashboardStats {
  periodDays: number;
  revenueCents: number;
  averageOrderValueCents: number;
  revenueTodayCents: number;
  ordersTodayCount: number;
  newCustomersPeriod: number;
  orderCounts: Record<string, number>;
  activeProducts: number;
  lowStockCount: number;
  outOfStockCount: number;
  /** `null` = no baseline for the comparison, which the UI shows as a dash. */
  revenueChangePct: number | null;
  ordersChangePct: number | null;
  topProducts: TopProductRow[];
  lowStockProducts: LowStockRow[];
  generatedAt: string;
}

export interface TopProductRow {
  productId: string | null;
  sku: string;
  nameEn: string;
  quantitySold: number;
  revenueCents: number;
}

export interface LowStockRow {
  id: string;
  sku: string;
  nameEn: string;
  availableStock: number;
  lowStockThreshold: number;
}

/** `GET /admin/dashboard/trend`. */
export interface TrendPoint {
  date: string;
  revenueCents: number;
  orders: number;
}

export interface HeatmapCell {
  weekday: number;
  hour: number;
  orders: number;
}

export interface DashboardTrend {
  periodDays: number;
  timezone: string;
  series: TrendPoint[];
  heatmap: HeatmapCell[];
  peak: { weekday: number; hour: number; orders: number } | null;
}

interface DashboardPayload {
  stats: DashboardStats;
  trend: DashboardTrend;
  movements: LedgerEntry[];
}

/** How many ledger rows the dashboard panel shows. */
const LEDGER_PREVIEW_LIMIT = 8;

/**
 * The dashboard store: one place that knows which endpoints feed which panel.
 *
 * It replaces two services that both fetched `GET /admin/dashboard` for the same
 * page, and the client-side aggregation they used to do with it. Nothing here
 * substitutes for a missing answer: a failed request clears the panel it fed and
 * leaves a message, so an outage never looks like a quiet shop.
 */
@Injectable({ providedIn: 'root' })
export class DashboardService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = `${environment.apiUrl}/admin/dashboard`;

  private readonly _stats = signal<DashboardStats | null>(null);
  private readonly _trend = signal<DashboardTrend | null>(null);
  private readonly _movements = signal<LedgerEntry[]>([]);
  private readonly _loading = signal<boolean>(false);
  private readonly _error = signal<string | null>(null);
  private readonly _period = signal<DashboardPeriod>(30);

  readonly stats = this._stats.asReadonly();
  readonly trend = this._trend.asReadonly();
  readonly movements = this._movements.asReadonly();
  readonly loading = this._loading.asReadonly();
  readonly error = this._error.asReadonly();
  readonly period = this._period.asReadonly();

  /** Every order in the window, whatever its status — summed from the API buckets. */
  readonly totalOrders = computed(() => {
    const counts = this._stats()?.orderCounts;
    if (!counts) return 0;
    return Object.values(counts).reduce((sum, n) => sum + n, 0);
  });

  /**
   * Orders a human has to act on now, taken from `OPEN_ORDER_STATUSES` — the same
   * list the status widget colours as urgent. Cancelled and refunded rows are not
   * "pending", and the enumeration lives in one file so the two cannot drift.
   */
  readonly pendingOrders = computed(() => {
    const counts = this._stats()?.orderCounts;
    if (!counts) return 0;
    return OPEN_ORDER_STATUSES.reduce((sum, status) => sum + (counts[status] ?? 0), 0);
  });

  /** Server-side timestamp of the figures on screen, for the "as of" line. */
  readonly generatedAt = computed(() => this._stats()?.generatedAt ?? null);

  /** One round-trip batch: the page asks for its whole view, never panel by panel. */
  loadDashboard(period: DashboardPeriod = this._period()): Observable<DashboardPayload | null> {
    this._period.set(period);
    this._loading.set(true);
    this._error.set(null);

    return forkJoin({
      stats: this.http.get<{ data: DashboardStats }>(this.apiUrl, {
        params: queryParams({ days: period }),
      }),
      trend: this.http.get<{ data: DashboardTrend }>(`${this.apiUrl}/trend`, {
        params: queryParams({ days: period }),
      }),
      movements: this.http.get<{ data: LedgerEntry[] }>(
        `${environment.apiUrl}/admin/inventory/movements`,
        { params: queryParams({ limit: LEDGER_PREVIEW_LIMIT }) },
      ),
    }).pipe(
      map((res) => ({
        stats: res?.stats?.data ?? null,
        trend: res?.trend?.data ?? null,
        movements: res?.movements?.data ?? [],
      })),
      map((payload) => {
        if (payload.stats === null) throw new Error('empty-response');
        this._stats.set(payload.stats);
        this._trend.set(payload.trend);
        this._movements.set(payload.movements);
        return payload;
      }),
      catchError((err) => {
        // Cleared, not kept: stale numbers under a fresh headline are worse than
        // an honest "could not load".
        this._stats.set(null);
        this._trend.set(null);
        this._movements.set([]);
        this._error.set(
          err?.error?.error?.message || 'تعذّر تحميل مؤشرات لوحة التحكم من الخادم.',
        );
        return of(null);
      }),
      finalize(() => this._loading.set(false)),
    );
  }

  /** Switches the aggregation window; the period is part of the server query. */
  setPeriod(period: DashboardPeriod): Observable<DashboardPayload | null> {
    return this.loadDashboard(period);
  }
}
