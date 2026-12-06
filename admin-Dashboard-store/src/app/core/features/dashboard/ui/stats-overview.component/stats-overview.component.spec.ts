import { ComponentFixture, TestBed } from '@angular/core/testing';
import { StatsOverviewComponent } from './stats-overview.component';
import { DashboardStats } from '../../data-access/dashboard.service';

function stats(partial: Partial<DashboardStats> = {}): DashboardStats {
  return {
    periodDays: 30,
    revenueCents: 0,
    averageOrderValueCents: 0,
    revenueTodayCents: 0,
    ordersTodayCount: 0,
    newCustomersPeriod: 0,
    orderCounts: {},
    activeProducts: 0,
    lowStockCount: 0,
    outOfStockCount: 0,
    revenueChangePct: null,
    ordersChangePct: null,
    topProducts: [],
    lowStockProducts: [],
    generatedAt: '2026-11-01T00:00:00.000Z',
    ...partial,
  } as DashboardStats;
}

describe('StatsOverviewComponent', () => {
  let fixture: ComponentFixture<StatsOverviewComponent>;
  let el: HTMLElement;

  function render(
    s: DashboardStats | null,
    opts: { totalOrders?: number; pendingOrders?: number; loading?: boolean; error?: string | null } = {},
  ): void {
    fixture = TestBed.createComponent(StatsOverviewComponent);
    fixture.componentRef.setInput('stats', s);
    fixture.componentRef.setInput('totalOrders', opts.totalOrders ?? 0);
    fixture.componentRef.setInput('pendingOrders', opts.pendingOrders ?? 0);
    fixture.componentRef.setInput('loading', opts.loading ?? false);
    fixture.componentRef.setInput('error', opts.error ?? null);
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }

  beforeEach(() => TestBed.configureTestingModule({ imports: [StatsOverviewComponent] }));

  const cardValues = (): string[] =>
    Array.from(el.querySelectorAll('.stat-card__value')).map((n) => n.textContent?.trim() ?? '');

  it('shows a loading line and no cards while the request is open', () => {
    render(null, { loading: true });
    expect(el.querySelectorAll('.stat-card')).toHaveLength(0);
    expect(el.querySelector('[role="status"]')?.textContent).toContain('جارٍ حساب المؤشرات');
  });

  it('shows the API failure instead of a row of zeros', () => {
    render(null, { error: 'تعذّر تحميل مؤشرات لوحة التحكم' });
    expect(el.querySelectorAll('.stat-card')).toHaveLength(0);
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('تعذّر تحميل مؤشرات');
  });

  it('says the servers returned nothing when the response was empty', () => {
    render(null);
    expect(el.querySelectorAll('.stat-card')).toHaveLength(0);
    expect(el.querySelector('.stats-state')?.textContent).toContain('لم تُرجع');
  });

  it('renders eight cards, all of them from API fields', () => {
    render(
      stats({
        revenueCents: 10_000_000,
        averageOrderValueCents: 150_000,
        revenueTodayCents: 250_000,
        ordersTodayCount: 3,
        newCustomersPeriod: 7,
        activeProducts: 42,
        lowStockCount: 9,
        outOfStockCount: 2,
      }),
      { totalOrders: 61, pendingOrders: 4 },
    );

    expect(el.querySelectorAll('.stat-card')).toHaveLength(8);
    expect(cardValues()).toEqual([
      '100,000 جم',
      '61',
      '1,500 جم',
      '2,500 جم',
      '4',
      '9',
      '42',
      '7',
    ]);
  });

  it('names the window the server aggregated over', () => {
    render(stats({ periodDays: 90 }));
    expect(el.textContent).toContain('خلال 90 يوماً');
  });

  it('draws a missing baseline as no comparison, not as a fabricated 0%', () => {
    render(stats({ revenueChangePct: null, ordersChangePct: null }));
    const tones = Array.from(el.querySelectorAll('.stat-card__change > span'));
    expect(tones).toHaveLength(2);
    for (const pill of tones) {
      expect(pill.getAttribute('data-tone')).toBe('flat');
      expect(pill.textContent).toContain('لا توجد فترة سابقة للمقارنة');
    }
  });

  it('follows the sign of the server percentage', () => {
    render(stats({ revenueChangePct: 12.5, ordersChangePct: -8 }));
    const [revenue, orders] = Array.from(el.querySelectorAll('.stat-card__change > span'));
    expect(revenue.getAttribute('data-tone')).toBe('up');
    expect(revenue.textContent).toContain('▲ 12.5%');
    expect(orders.getAttribute('data-tone')).toBe('down');
    expect(orders.textContent).toContain('▼ 8%');
  });

  it('calls an exactly flat period flat', () => {
    render(stats({ revenueChangePct: 0 }));
    const pill = el.querySelector('.stat-card__change > span');
    expect(pill?.getAttribute('data-tone')).toBe('flat');
    expect(pill?.textContent).toContain('بدون تغيّر');
  });

  it('splits the pending figure using the shared status names', () => {
    render(stats({ orderCounts: { AWAITING_PAYMENT: 3, PREPARING: 2, DELIVERED: 9 } }), {
      pendingOrders: 5,
    });
    const card = el.querySelector('.stat-card--pending');
    expect(card?.textContent).toContain('3 في انتظار الدفع');
    expect(card?.textContent).toContain('2 قيد التجهيز المعملي');
    // DELIVERED is not an action item, so it never appears as one.
    expect(card?.textContent).not.toContain('تم التوصيل');
  });

  it('keeps the out-of-stock line tied to the count that came back', () => {
    render(stats({ lowStockCount: 9, outOfStockCount: 2 }));
    expect(el.querySelector('.stat-card__sub-warn')?.textContent?.trim()).toBe('2 منها نافد تماماً');
  });
});
