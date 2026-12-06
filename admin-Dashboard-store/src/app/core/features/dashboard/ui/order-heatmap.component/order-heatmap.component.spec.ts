import { ComponentFixture, TestBed } from '@angular/core/testing';
import { OrderHeatmapComponent } from './order-heatmap.component';
import { DashboardTrend } from '../../data-access/dashboard.service';

function trend(partial: Partial<DashboardTrend> = {}): DashboardTrend {
  return {
    periodDays: 30,
    timezone: 'Africa/Cairo',
    series: [],
    heatmap: [
      { weekday: 3, hour: 14, orders: 2 },
      { weekday: 3, hour: 15, orders: 5 },
      { weekday: 6, hour: 20, orders: 1 },
    ],
    peak: { weekday: 3, hour: 15, orders: 5 },
    ...partial,
  } as DashboardTrend;
}

describe('OrderHeatmapComponent', () => {
  let fixture: ComponentFixture<OrderHeatmapComponent>;
  let component: OrderHeatmapComponent;
  let el: HTMLElement;

  /** Renders the states that produce DOM; jsdom cannot host an ECharts canvas. */
  function render(
    inputs: Partial<{ trend: DashboardTrend | null; loading: boolean; error: string | null }> = {},
  ): void {
    fixture = TestBed.createComponent(OrderHeatmapComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('trend', inputs.trend ?? null);
    fixture.componentRef.setInput('loading', inputs.loading ?? false);
    fixture.componentRef.setInput('error', inputs.error ?? null);
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }

  /** Inputs without a change-detection pass, for the signal maths. */
  function withTrend(partial: Partial<DashboardTrend> = {}): OrderHeatmapComponent {
    fixture = TestBed.createComponent(OrderHeatmapComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('trend', trend(partial));
    return component;
  }

  beforeEach(() => TestBed.configureTestingModule({ imports: [OrderHeatmapComponent] }));

  it('says the density is being computed rather than drawing a blank grid', () => {
    render({ loading: true });
    expect(el.querySelector('[role="status"]')).not.toBeNull();
    expect(el.querySelector('app-echarts')).toBeNull();
  });

  it('reports the failure instead of an all-quiet week', () => {
    render({ error: 'تعذّر تحميل مؤشرات لوحة التحكم' });
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('تعذّر تحميل');
    expect(el.querySelector('app-echarts')).toBeNull();
  });

  it('distinguishes a window with no orders from one that never answered', () => {
    render({ trend: trend({ heatmap: [] }) });
    expect(el.textContent).toContain('لا توجد طلبات مسجلة');
    expect(withTrend({ heatmap: [] }).hasCells()).toBe(false);
  });

  it('counts the orders behind the grid and the hours that produced them', () => {
    const busiest = withTrend().busiest();
    // 2 + 5 + 1 across three non-empty cells; the rest of the week is quiet.
    expect(busiest).toEqual({ orders: 8, cells: 3 });
    expect(withTrend({ heatmap: [] }).busiest()).toBeNull();
  });

  it('names the busiest hour when the API named one', () => {
    expect(withTrend().peak()).toContain('15:00');
    expect(withTrend({ peak: null }).peak()).toBeNull();
  });

  it('paints a whole week, zero-filled, so quiet hours read as quiet', () => {
    const option = withTrend().option() as any;
    expect(option.series[0].data).toHaveLength(7 * 24);
    const cells = option.series[0].data as [number, number, number][];
    expect(cells[3 * 24 + 14]).toEqual([14, 3, 2]);
    expect(cells[0]).toEqual([0, 0, 0]);
  });

  it('shows the window it was given in the header', () => {
    // An empty grid keeps the header outside the state branches, so the period
    // line is checked without asking jsdom for a canvas.
    render({ trend: trend({ heatmap: [] }) });
    expect(el.querySelector('.heatmap-period')?.textContent).toContain('Africa/Cairo');
    expect(el.querySelector('.heatmap-period')?.textContent).toContain('30');
  });
});
