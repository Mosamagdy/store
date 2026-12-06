import { ComponentFixture, TestBed } from '@angular/core/testing';
import { SalesChartComponent } from './sales-chart.component';
import { DashboardTrend } from '../../data-access/dashboard.service';

function trend(partial: Partial<DashboardTrend> = {}): DashboardTrend {
  return {
    periodDays: 30,
    timezone: 'Africa/Cairo',
    series: [
      { date: '2026-10-11', revenueCents: 120000, orders: 4 },
      { date: '2026-11-09', revenueCents: 0, orders: 0 },
    ],
    heatmap: [],
    peak: { weekday: 3, hour: 14, orders: 2 },
    ...partial,
  } as DashboardTrend;
}

describe('SalesChartComponent', () => {
  let fixture: ComponentFixture<SalesChartComponent>;
  let component: SalesChartComponent;
  let el: HTMLElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [SalesChartComponent] }).compileComponents();
  });

  /**
   * Only the states that produce DOM are rendered here: jsdom gives ECharts
   * neither a canvas nor a ResizeObserver, so mounting a non-empty series would
   * fail for environmental reasons. The chart's data mapping is covered by
   * `dashboard.charts.spec.ts`, its signal maths below without a render pass,
   * and the actual painting by the browser verification.
   */
  function render(
    inputs: Partial<{ trend: DashboardTrend | null; loading: boolean; error: string | null }> = {},
  ): void {
    fixture = TestBed.createComponent(SalesChartComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('trend', inputs.trend ?? null);
    fixture.componentRef.setInput('loading', inputs.loading ?? false);
    fixture.componentRef.setInput('error', inputs.error ?? null);
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }

  /** Sets inputs without a change-detection pass, so no canvas is ever asked for. */
  function withTrend(partial: Partial<DashboardTrend> = {}): SalesChartComponent {
    fixture = TestBed.createComponent(SalesChartComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('trend', trend(partial));
    return component;
  }

  it('announces that the series is being fetched instead of drawing an empty chart', () => {
    render({ loading: true });
    const state = el.querySelector('[role="status"]');
    expect(state).not.toBeNull();
    expect(el.querySelector('app-echarts')).toBeNull();
  });

  it('shows the server wording when the request failed and invents nothing', () => {
    render({ error: 'تعذّر الوصول إلى قاعدة البيانات' });
    const alert = el.querySelector('[role="alert"]');
    expect(alert?.textContent?.trim()).toBe('تعذّر الوصول إلى قاعدة البيانات');
    expect(el.querySelector('app-echarts')).toBeNull();
  });

  it('separates an empty window from a missing one', () => {
    render({ trend: trend({ series: [] }) });
    expect(el.querySelector('app-echarts')).toBeNull();
    expect(component.hasSeries()).toBe(false);
    expect(el.textContent).toContain('لا توجد أيام مبيعات');
  });

  it('names the first and the last day of the window it was given', () => {
    expect(withTrend().rangeLabel()).toBe('11/10 – 9/11');
  });

  it('leaves the range blank until data arrives rather than showing a placeholder', () => {
    render({ trend: null });
    expect(component.rangeLabel()).toBe('');
  });

  it('plots pounds, never the cents the API sends', () => {
    const option = withTrend().option() as any;
    expect(option.series[0].data).toEqual([1200, 0]);
    expect(option.series[1].data).toEqual([4, 0]);
    expect(option.xAxis.data).toEqual(['11/10', '9/11']);
  });

  it('describes the busiest hour and disappears when there is none', () => {
    const peak = withTrend().peak();
    expect(peak).toContain('14:00');
    expect(peak).toContain('2');

    expect(withTrend({ peak: null }).peak()).toBeNull();
  });

  it('tells a screen reader what is on the canvas', () => {
    expect(withTrend().ariaLabel()).toContain('30');
    expect(withTrend({ series: [] }).ariaLabel()).toContain('لا توجد بيانات');
  });
});
