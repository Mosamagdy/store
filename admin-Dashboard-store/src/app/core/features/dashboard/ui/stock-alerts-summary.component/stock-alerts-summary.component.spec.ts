import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { StockAlertsSummaryComponent } from './stock-alerts-summary.component';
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

describe('StockAlertsSummaryComponent', () => {
  let fixture: ComponentFixture<StockAlertsSummaryComponent>;
  let el: HTMLElement;

  function render(inputs: Partial<{ stats: DashboardStats | null; loading: boolean; error: string | null }> = {}): void {
    fixture = TestBed.createComponent(StockAlertsSummaryComponent);
    fixture.componentRef.setInput('stats', inputs.stats ?? null);
    fixture.componentRef.setInput('loading', inputs.loading ?? false);
    fixture.componentRef.setInput('error', inputs.error ?? null);
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }

  beforeEach(() => TestBed.configureTestingModule({ imports: [StockAlertsSummaryComponent], providers: [provideRouter([])] }));

  it('shows no list when the request has not answered yet', () => {
    render({ loading: true });
    expect(el.querySelector('.alerts-list')).toBeNull();
    expect(el.querySelector('[role="status"]')?.textContent).toContain('جارٍ حساب الحدود');
  });

  it('shows the server error instead of an empty warehouse', () => {
    render({ error: 'تعذّر التحميل' });
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('تعذّر التحميل');
    expect(el.querySelector('.alerts-list')).toBeNull();
  });

  it('labels a genuinely clean stock report as such, not as a failure', () => {
    render({ stats: stats() });
    expect(el.querySelector('.alerts-state--ok')?.textContent).toContain('لا يوجد أي مستحضر');
  });

  it('splits empty and short shelves without double-counting', () => {
    render({
      stats: stats({
        lowStockCount: 12,
        outOfStockCount: 4,
        lowStockProducts: [
          { id: '1', sku: 'CRM-1', nameEn: 'Cream', availableStock: 0, lowStockThreshold: 10 },
          { id: '2', sku: 'LOT-2', nameEn: 'Lotion', availableStock: 4, lowStockThreshold: 10 },
        ],
      }),
    });

    const pills = Array.from(el.querySelectorAll('.alerts-count')).map((p) => p.textContent?.trim());
    // 12 at-or-below includes the 4 empty ones, so "منخفض" must read 8.
    expect(pills).toEqual(['4 نفد', '8 منخفض']);
  });

  it('derives severity from the product\'s own threshold', () => {
    render({
      stats: stats({
        lowStockCount: 3,
        outOfStockCount: 1,
        lowStockProducts: [
          { id: '1', sku: 'A', nameEn: 'Empty', availableStock: 0, lowStockThreshold: 10 },
          { id: '2', sku: 'B', nameEn: 'Critical', availableStock: 5, lowStockThreshold: 10 },
          // 20 on the shelf against a threshold of 40 is "low", not critical: half of 40 is 20.
          { id: '3', sku: 'C', nameEn: 'Bulk', availableStock: 21, lowStockThreshold: 40 },
        ],
      }),
    });

    const severities = Array.from(el.querySelectorAll('.alerts-item')).map((li) => li.getAttribute('data-severity'));
    expect(severities).toEqual(['out', 'critical', 'low']);
    expect(el.querySelectorAll('.alerts-item__name')[2].getAttribute('href')).toContain('/products');
  });

  it('admits when the preview hides part of the problem', () => {
    render({
      stats: stats({
        lowStockCount: 200,
        outOfStockCount: 5,
        lowStockProducts: Array.from({ length: 20 }, (_, i) => ({
          id: String(i),
          sku: `SKU-${i}`,
          nameEn: `Item ${i}`,
          availableStock: 1,
          lowStockThreshold: 10,
        })),
      }),
    });

    expect(el.querySelectorAll('.alerts-item')).toHaveLength(20);
    // 200 total minus the 20 listed.
    expect(el.querySelector('.alerts-more')?.textContent).toContain('180');
  });

  it('never claims a count it did not receive', () => {
    render({ stats: null });
    expect(el.querySelector('.alerts-counts')).toBeNull();
    expect(el.textContent).toContain('لم تُحمّل بيانات المخزون');
  });
});
