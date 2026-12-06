import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { ORDER_STATUSES, orderStatusLabel, orderStatusTone } from '../../../../services/order-status.rules';

/**
 * How many orders sit in each `OrderStatus` for the selected window.
 *
 * The source is `GET /admin/dashboard` → `orderCounts`, produced by a single
 * `GROUP BY status` in SQL. The widget used to reach into a second dashboard
 * service of its own; it is now a pure view of the numbers the page already
 * fetched, so it cannot disagree with the cards above it.
 */
@Component({
  selector: 'app-order-status-widget',
  standalone: true,
  imports: [],
  templateUrl: './order-status-widget.component.html',
  styleUrl: './order-status-widget.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class OrderStatusWidgetComponent {
  readonly counts = input.required<Record<string, number> | null>();
  readonly loading = input<boolean>(false);
  readonly error = input<string | null>(null);

  /** Every status is listed, including the ones currently at zero. */
  readonly statuses = computed(() =>
    ORDER_STATUSES.map((status) => ({
      status,
      label: orderStatusLabel(status),
      tone: orderStatusTone(status),
      count: this.counts()?.[status] ?? 0,
    })),
  );

  readonly total = computed(() =>
    this.statuses().reduce((sum, row) => sum + row.count, 0),
  );

  readonly hasData = computed(() => this.counts() !== null);
}
