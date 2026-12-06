import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  OnDestroy,
  OnChanges,
  SimpleChanges,
  input,
  viewChild,
  signal,
} from '@angular/core';
import type { ECharts, EChartsCoreOption } from 'echarts/core';

/**
 * Standalone host for one ECharts instance — chart modules load lazily on first paint.
 */
@Component({
  selector: 'app-echarts',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `@if (ready()) {
    <div
      #host
      class="chart-host"
      dir="ltr"
      role="img"
      [attr.aria-label]="ariaLabel()"
      [style.height.px]="height()"
    ></div>
  } @else {
    <div class="chart-host chart-host--loading" [style.height.px]="height()" aria-busy="true"></div>
  }`,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    .chart-host {
      width: 100%;
    }
    .chart-host--loading {
      background: linear-gradient(90deg, #f3f4f6 0%, #e5e7eb 50%, #f3f4f6 100%);
      background-size: 200% 100%;
      animation: shimmer 1.2s ease infinite;
      border-radius: 8px;
    }
    @keyframes shimmer {
      0% {
        background-position: 100% 0;
      }
      100% {
        background-position: -100% 0;
      }
    }
  `,
})
export class EchartsComponent implements AfterViewInit, OnChanges, OnDestroy {
  readonly option = input.required<EChartsCoreOption>();
  readonly height = input<number>(280);
  readonly ariaLabel = input<string>('');

  readonly ready = signal(false);

  private readonly host = viewChild<ElementRef<HTMLDivElement>>('host');
  private chart: ECharts | undefined;
  private resizeObserver: ResizeObserver | undefined;
  private echartsMod: typeof import('echarts/core') | null = null;

  ngAfterViewInit(): void {
    void this.initChart();
  }

  private async initChart(): Promise<void> {
    const echarts = await import('echarts/core');
    const { BarChart, HeatmapChart, LineChart } = await import('echarts/charts');
    const {
      GridComponent,
      LegendComponent,
      MarkPointComponent,
      TooltipComponent,
      VisualMapComponent,
    } = await import('echarts/components');
    const { CanvasRenderer } = await import('echarts/renderers');
    echarts.use([
      BarChart,
      LineChart,
      HeatmapChart,
      GridComponent,
      TooltipComponent,
      LegendComponent,
      VisualMapComponent,
      MarkPointComponent,
      CanvasRenderer,
    ]);
    this.echartsMod = echarts;
    this.ready.set(true);
    await Promise.resolve();
    const el = this.host()?.nativeElement;
    if (!el) return;
    this.chart = echarts.init(el);
    this.chart.setOption(this.option());
    this.resizeObserver = new ResizeObserver(() => this.chart?.resize());
    this.resizeObserver.observe(el);
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['option'] && !changes['option'].firstChange) {
      this.chart?.setOption(this.option(), true);
    }
  }

  ngOnDestroy(): void {
    this.resizeObserver?.disconnect();
    this.resizeObserver = undefined;
    this.chart?.dispose();
    this.chart = undefined;
  }
}