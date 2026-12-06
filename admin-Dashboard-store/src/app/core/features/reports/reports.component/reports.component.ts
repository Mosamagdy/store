import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { OrderAdminService, OrderAdminItem } from '../../orders/data-access/order-admin.service';
import { ReportService, FinancialRange } from '../data-access/report.service';

type RangeKey = 'today' | 'week' | 'month' | 'all';

/**
 * How many invoices the ledger table shows. It is a preview of the period, and
 * the page says so: the money above it comes from the server's aggregate over
 * every order in the window, not from these rows.
 */
const LEDGER_ROW_LIMIT = 50;

@Component({
  selector: 'app-reports',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './reports.component.html',
  styleUrl: './reports.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ReportsComponent implements OnInit {
  private readonly reportService = inject(ReportService);
  private readonly orderService = inject(OrderAdminService);

  readonly report = this.reportService.report;
  readonly orders = this.orderService.orders;
  readonly rowLimit = LEDGER_ROW_LIMIT;

  readonly loading = computed(
    () => this.reportService.loading() || this.orderService.loading(),
  );
  /** Whichever read failed last says what is wrong on this page. */
  readonly error = computed(
    () => this.reportService.error() ?? this.orderService.error(),
  );

  readonly selectedRange = signal<RangeKey>('month');
  /** The window the numbers on screen were taken over, as sent to the server. */
  readonly range = signal<FinancialRange>({});

  readonly revenue = computed(() => this.report()?.revenue ?? null);

  readonly ordersInWindow = computed(() => this.report()?.orders.total ?? 0);

  readonly payments = computed(() => {
    const byStatus = this.report()?.orders.byPaymentStatus;
    if (!byStatus) return null;
    return {
      paid: byStatus['PAID'] ?? 0,
      pending: byStatus['PENDING'] ?? 0,
      failed: byStatus['FAILED'] ?? 0,
    };
  });

  /** `null` means "no sale to average", which the card shows as a dash. */
  readonly avgOrderValueEgp = computed(() => {
    const revenue = this.revenue();
    if (!revenue || revenue.ordersCount === 0) return null;
    return Math.round(revenue.averageOrderValueCents / 100);
  });

  /** Which order statuses the revenue figures include, in the admin's words. */
  readonly revenueScopeLabel = 'طلبات قيد التجهيز أو الشحن أو التسليم';

  ngOnInit(): void {
    this.load();
  }

  setRange(key: RangeKey): void {
    if (this.selectedRange() === key) return;
    this.selectedRange.set(key);
    this.load();
  }

  load(): void {
    const range = this.rangeFor(this.selectedRange());
    this.range.set(range);

    // Money comes from SQL aggregates; the table is only the newest invoices of
    // the same window, and it is asked for with the same bounds.
    this.reportService.fetchFinancials(range).subscribe();
    this.orderService
      .fetchOrders({ ...range, limit: LEDGER_ROW_LIMIT, order: 'desc' })
      .subscribe({ error: () => {} });
  }

  /**
   * Boundaries are built here and sent as absolute instants, so the server —
   * not a browser tab with a filtered array — decides what falls in the period.
   */
  private rangeFor(key: RangeKey): FinancialRange {
    const now = new Date();
    if (key === 'today') {
      const start = new Date(now);
      start.setHours(0, 0, 0, 0);
      return { from: start.toISOString(), to: now.toISOString() };
    }
    if (key === 'week') {
      return { from: daysBefore(now, 7).toISOString(), to: now.toISOString() };
    }
    if (key === 'month') {
      return { from: daysBefore(now, 30).toISOString(), to: now.toISOString() };
    }
    // "All periods" is genuinely unbounded; no fabricated start date.
    return {};
  }

  exportFinancialCsv(): void {
    const rows = this.orders();
    if (rows.length === 0) return;

    const headers = 'OrderNumber,Date,Customer,SubtotalEGP,DiscountEGP,ShippingEGP,TotalEGP,PaymentStatus,OrderStatus';
    const body = rows.map((o: OrderAdminItem) => {
      const cust = (o.customerContact || o.customerName || 'زائر').replace(/,/g, '');
      const sub = (o.subtotalCents / 100).toFixed(2);
      const disc = (o.discountCents / 100).toFixed(2);
      const ship = (o.shippingCostCents / 100).toFixed(2);
      const tot = (o.totalCents / 100).toFixed(2);
      const date = o.createdAt ? o.createdAt.slice(0, 10) : '';
      return `${o.orderNumber},${date},${cust},${sub},${disc},${ship},${tot},${o.paymentStatus},${o.status}`;
    });

    const csv = [headers, ...body].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    // The name states what the file holds: the invoices listed, not the period.
    link.download = `ledger-${this.selectedRange()}-${rows.length}-invoices.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }
}

function daysBefore(date: Date, days: number): Date {
  return new Date(date.getTime() - days * 86_400_000);
}
