import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { EChartsCoreOption } from 'echarts/core';
import { DashboardTrend } from '../../data-access/dashboard.service';
import { buildTrendOption, dayLabel, peakText } from '../../data-access/dashboard.charts';
import { EchartsComponent } from '../../../../shared/components/echarts/echarts.component';

/**
 * Daily revenue and order volume for the selected window.
 *
 * The bars used to be divs whose height was a percentage of the biggest value
 * the browser happened to hold, with one invented "اليوم" data point whenever
 * nothing had loaded. This draws the server's `generate_series` output, which
 * includes the days with no sales as genuine zeros.
 */
@Component({
  selector: 'app-sales-chart',
  standalone: true,
  imports: [EchartsComponent],
  templateUrl: './sales-chart.component.html',
  styleUrl: './sales-chart.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SalesChartComponent {
  readonly trend = input.required<DashboardTrend | null>();
  readonly loading = input<boolean>(false);
  readonly error = input<string | null>(null);

  readonly option = computed<EChartsCoreOption>(() =>
    buildTrendOption(this.trend()?.series ?? []),
  );

  /** A window with no days at all is a different statement from a flat one. */
  readonly hasSeries = computed(() => (this.trend()?.series.length ?? 0) > 0);

  readonly rangeLabel = computed(() => {
    const series = this.trend()?.series ?? [];
    if (series.length === 0) return '';
    return `${dayLabel(series[0].date)} – ${dayLabel(series[series.length - 1].date)}`;
  });

  /** Everything the chart can say about demand concentration. */
  readonly peak = computed(() => peakText(this.trend()?.peak ?? null));

  readonly ariaLabel = computed(() =>
    this.hasSeries()
      ? `مؤشرات الإيراد والطلبات اليومية خلال ${this.trend()!.periodDays} يوم`
      : 'لا توجد بيانات مبيعات للفترة المحددة',
  );
}
