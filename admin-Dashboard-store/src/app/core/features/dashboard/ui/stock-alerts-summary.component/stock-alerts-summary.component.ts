import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DashboardStats, LowStockRow } from '../../data-access/dashboard.service';
import { stockAlertSeverity, STOCK_ALERT_SEVERITY_LABEL, StockAlertSeverity } from '../../../../services/catalog.rules';

/**
 * The SKUs the warehouse itself reports as being at or under their own
 * `lowStockThreshold` (`stats.lowStockProducts`, ranked in SQL).
 *
 * It replaces "Lot Control Summary", which implied lot/batch tracking this schema
 * does not have: there is no Lot table, so no expiry date and no lot code could be
 * shown honestly. The counts come from `lowStockCount` / `outOfStockCount` and not
 * from the length of the list, because the list is a capped preview — twenty rows
 * of a two-hundred-SKU problem.
 */
@Component({
  selector: 'app-stock-alerts-summary',
  standalone: true,
  imports: [RouterLink],
  templateUrl: './stock-alerts-summary.component.html',
  styleUrl: './stock-alerts-summary.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StockAlertsSummaryComponent {
  readonly stats = input.required<DashboardStats | null>();
  readonly loading = input<boolean>(false);
  readonly error = input<string | null>(null);

  readonly rows = computed<LowStockRow[]>(() => this.stats()?.lowStockProducts ?? []);

  /** Every LIVE SKU at or under its own threshold, empties included. */
  readonly lowCount = computed(() => this.stats()?.lowStockCount ?? 0);
  readonly outCount = computed(() => this.stats()?.outOfStockCount ?? 0);

  /**
   * `lowStockCount` already contains the empty shelves, so the "منخفض" pill has to
   * subtract them or the two numbers would double-count the same SKUs.
   */
  readonly shortCount = computed(() => Math.max(0, this.lowCount() - this.outCount()));

  /** Rows the preview deliberately leaves out, so the panel can say so. */
  readonly hiddenCount = computed(() => Math.max(0, this.lowCount() - this.rows().length));

  readonly hasData = computed(() => this.stats() !== null);

  severity(row: LowStockRow): StockAlertSeverity {
    return stockAlertSeverity(row.availableStock, row.lowStockThreshold);
  }

  protected readonly severityLabel = STOCK_ALERT_SEVERITY_LABEL;
}
