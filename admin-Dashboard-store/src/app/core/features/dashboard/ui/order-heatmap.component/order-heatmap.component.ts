import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { EChartsCoreOption } from 'echarts/core';
import { DashboardTrend } from '../../data-access/dashboard.service';
import { buildHeatmapOption, peakText, WEEKDAYS_AR } from '../../data-access/dashboard.charts';
import { EchartsComponent } from '../../../../shared/components/echarts/echarts.component';

/**
 * When the shop actually receives orders: weekday × hour.
 *
 * The cells are the API's own `GROUP BY weekday, hour` counts over the selected
 * window. Nothing is smoothed, binned or padded here apart from the zero-fill
 * that turns "no rows for this hour" into an explicit 0 on the grid.
 */
@Component({
  selector: 'app-order-heatmap',
  standalone: true,
  imports: [EchartsComponent],
  templateUrl: './order-heatmap.component.html',
  styleUrl: './order-heatmap.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class OrderHeatmapComponent {
  readonly trend = input.required<DashboardTrend | null>();
  readonly loading = input<boolean>(false);
  readonly error = input<string | null>(null);

  readonly weekdays = WEEKDAYS_AR;

  readonly option = computed<EChartsCoreOption>(() =>
    buildHeatmapOption(this.trend()?.heatmap ?? []),
  );

  readonly hasCells = computed(() => (this.trend()?.heatmap.length ?? 0) > 0);

  readonly peak = computed(() => peakText(this.trend()?.peak ?? null));

  readonly busiest = computed(() => {
    const cells = this.trend()?.heatmap ?? [];
    if (cells.length === 0) return null;
    const orders = cells.reduce((sum, c) => sum + c.orders, 0);
    return { orders, cells: cells.length };
  });

  readonly ariaLabel = computed(() =>
    this.hasCells()
      ? 'خريطة حرارية لعدد الطلبات حسب يوم الأسبوع والساعة'
      : 'لا توجد طلبات مسجلة داخل هذه الفترة',
  );
}
