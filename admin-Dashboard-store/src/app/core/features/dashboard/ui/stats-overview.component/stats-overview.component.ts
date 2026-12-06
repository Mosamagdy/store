import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { DashboardStats } from '../../data-access/dashboard.service';
import { OPEN_ORDER_STATUSES, orderStatusLabel } from '../../../../services/order-status.rules';

/**
 * The KPI row. Every figure on it is a field of `GET /admin/dashboard`, and the
 * two "change" badges are the API's own comparison against the previous window.
 *
 * The row used to render `revenueChange`/`ordersChange` inside a permanently
 * green "▲ % هذا الشهر" pill. Nothing ever wrote those fields, so the dashboard
 * advertised a fabricated growth rate next to real money. A missing baseline is
 * now drawn as a dash, which is the truth.
 */
@Component({
  selector: 'app-stats-overview',
  standalone: true,
  imports: [DecimalPipe],
  templateUrl: './stats-overview.component.html',
  styleUrl: './stats-overview.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StatsOverviewComponent {
  readonly stats = input.required<DashboardStats | null>();
  /** Computed by the store from `orderCounts`, so the rule lives in one place. */
  readonly totalOrders = input.required<number>();
  readonly pendingOrders = input.required<number>();
  readonly loading = input<boolean>(false);
  readonly error = input<string | null>(null);

  /** Integer piastres in, whole EGP out — the project-wide money convention. */
  readonly egp = (cents: number | null | undefined): number => Math.round((cents ?? 0) / 100);

  readonly revenueEgp = computed(() => this.egp(this.stats()?.revenueCents));
  readonly averageOrderEgp = computed(() => this.egp(this.stats()?.averageOrderValueCents));
  readonly revenueTodayEgp = computed(() => this.egp(this.stats()?.revenueTodayCents));

  readonly periodLabel = computed(() => {
    const days = this.stats()?.periodDays;
    if (!days) return '';
    return `خلال ${days} يوماً`;
  });

  /**
   * `null` is not 0: the pill only speaks when the server sent a comparison, and
   * the colour follows the sign instead of being hardcoded to "up".
   */
  readonly revenueChange = computed(() => this.describeChange(this.stats()?.revenueChangePct));
  readonly ordersChange = computed(() => this.describeChange(this.stats()?.ordersChangePct));

  /**
   * Which statuses make up the "needs action" figure. Rendered from
   * `OPEN_ORDER_STATUSES` so this card and the status widget can never disagree
   * about what pending means, or call it by two different Arabic names.
   */
  readonly pendingRows = computed(() => {
    const counts = this.stats()?.orderCounts;
    if (!counts) return null;
    return OPEN_ORDER_STATUSES.map((status) => ({
      status,
      label: orderStatusLabel(status),
      count: counts[status] ?? 0,
    }));
  });

  /** `3 في انتظار الدفع · 2 قيد التجهيز المعملي`, built from the shared vocabulary. */
  readonly pendingSplitText = computed(() => {
    const rows = this.pendingRows();
    if (!rows) return '';
    return rows.map((row) => `${row.count} ${row.label}`).join(' · ');
  });

  private describeChange(pct: number | null | undefined): {
    text: string;
    tone: 'up' | 'down' | 'flat';
  } {
    if (pct === null || pct === undefined) {
      return { text: 'لا توجد فترة سابقة للمقارنة', tone: 'flat' };
    }
    if (pct === 0) return { text: 'بدون تغيّر عن الفترة السابقة', tone: 'flat' };
    const value = `${Math.abs(pct)}%`;
    return pct > 0
      ? { text: `▲ ${value} عن الفترة السابقة`, tone: 'up' }
      : { text: `▼ ${value} عن الفترة السابقة`, tone: 'down' };
  }
}
