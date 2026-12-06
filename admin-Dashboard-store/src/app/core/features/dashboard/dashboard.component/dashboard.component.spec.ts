import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient, HttpRequest } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { By } from '@angular/platform-browser';
import { DashboardComponent } from './dashboard.component';
import { DashboardStats, DashboardTrend } from '../data-access/dashboard.service';
import { environment } from '../../../../../environments/environment';

const BASE = environment.apiUrl;

/**
 * The window payload is flushed with empty `series`/`heatmap` on purpose: jsdom
 * has neither a canvas nor a ResizeObserver, so handing the chart panels real
 * points would make them mount ECharts and die for environmental reasons. The
 * chart option maths lives in `dashboard.charts.spec.ts`.
 */
function stats(partial: Partial<DashboardStats> = {}): DashboardStats {
  return {
    periodDays: 30,
    revenueCents: 50000000,
    averageOrderValueCents: 250000,
    revenueTodayCents: 100000,
    ordersTodayCount: 2,
    newCustomersPeriod: 3,
    orderCounts: { AWAITING_PAYMENT: 4, PREPARING: 2, DELIVERED: 9, CANCELLED: 1 },
    activeProducts: 40,
    lowStockCount: 6,
    outOfStockCount: 2,
    revenueChangePct: 10,
    ordersChangePct: null,
    topProducts: [
      { productId: 'p1', sku: 'SR-020', nameEn: 'Renewal Elixir', quantitySold: 12, revenueCents: 1575000 },
    ],
    lowStockProducts: [
      { id: 'l1', sku: 'CR-100', nameEn: 'Hydra Cream', availableStock: 0, lowStockThreshold: 10 },
    ],
    generatedAt: '2026-11-09T08:00:00.000Z',
    ...partial,
  } as DashboardStats;
}

const trend: DashboardTrend = {
  periodDays: 30,
  timezone: 'Africa/Cairo',
  series: [],
  heatmap: [],
  peak: null,
};

const MOVEMENTS = [
  {
    id: 'm1',
    at: '2026-11-09T07:00:00.000Z',
    type: 'ADJUST',
    reasonCode: 'ADMIN_ADJUST_IN',
    quantityDelta: 5,
    stockAfter: 55,
    product: { id: 'p1', sku: 'CR-100', nameAr: 'كريم مرطب' },
  },
];

describe('DashboardComponent', () => {
  let fixture: ComponentFixture<DashboardComponent>;
  let component: DashboardComponent;
  let el: HTMLElement;
  let httpMock: HttpTestingController;

  // `?days=` travels inside the URL string, so the path is compared without it.
  const pathOf = (req: HttpRequest<unknown>): string => req.url.split('?')[0];
  const paramOf = (req: HttpRequest<unknown>, name: string): string | null =>
    new URL(req.urlWithParams, 'http://dashboard.test').searchParams.get(name);

  const statsReq = () => httpMock.expectOne((r) => pathOf(r) === `${BASE}/admin/dashboard`);
  const trendReq = () =>
    httpMock.expectOne((r) => pathOf(r) === `${BASE}/admin/dashboard/trend`);
  const ledgerReq = () =>
    httpMock.expectOne((r) => pathOf(r) === `${BASE}/admin/inventory/movements`);

  function open(): void {
    fixture = TestBed.createComponent(DashboardComponent);
    component = fixture.componentInstance;
    fixture.detectChanges(); // ngOnInit fires the batch
    el = fixture.nativeElement as HTMLElement;
  }

  function flushAnswers(body?: Partial<{ stats: DashboardStats; trend: DashboardTrend }>): void {
    statsReq().flush({ data: body?.stats ?? stats() });
    trendReq().flush({ data: body?.trend ?? trend });
    ledgerReq().flush({ data: MOVEMENTS });
    fixture.detectChanges();
  }

  /**
   * Fails the batch through the first endpoint only: `forkJoin` cancels the
   * siblings the moment one errors, so flushing them afterwards is impossible
   * (and the cancellation is exactly what a browser would have done).
   */
  function flushErrors(message?: string): void {
    const body = message ? { error: { code: 'X', message, statusCode: 500 } } : {};
    statsReq().flush(body, { status: 500, statusText: 'Error' });
    // Cancelled requests stay in the pending list; drop them so the retry test
    // cannot match a request from the batch that already died.
    httpMock.match(() => true);
    fixture.detectChanges();
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [DashboardComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify({ ignoreCancelled: true }));

  it('asks each endpoint exactly once for the whole page', () => {
    open();
    // Regression: two services both fetched `/admin/dashboard` for this one page.
    const urls = httpMock
      .match(() => true)
      .map((req) => req.request.urlWithParams)
      .sort();
    expect(urls).toHaveLength(3);
    expect(urls.filter((u) => u.endsWith('/admin/dashboard?days=30'))).toHaveLength(1);
  });

  it('hands the server numbers down to the panels that display them', () => {
    open();
    flushAnswers();

    const chart = fixture.debugElement.query(By.css('app-sales-chart')).componentInstance;
    expect(chart.trend()).toEqual(trend);

    const alerts = fixture.debugElement.query(By.css('app-stock-alerts-summary')).componentInstance;
    expect(alerts.stats().lowStockCount).toBe(6);

    const ledger = fixture.debugElement
      .query(By.css('app-recent-inventory-table'))
      .componentInstance;
    expect(ledger.rows()).toEqual(MOVEMENTS);

    expect(component.totalOrders()).toBe(16);
    expect(component.pendingOrders()).toBe(6);
  });

  it('sends the chosen window to the API instead of re-cutting the data locally', () => {
    open();
    flushAnswers();

    const sevenDayBtn = Array.from(el.querySelectorAll<HTMLButtonElement>('.db-period__btn')).find(
      (btn) => btn.textContent?.includes('7'),
    );
    sevenDayBtn!.click();
    fixture.detectChanges();

    // `expectOne` takes a request out of the pending list, so the batch asserted
    // here is answered from the very same handles and never left hanging.
    const statsCall = statsReq();
    const trendCall = trendReq();
    expect(paramOf(statsCall.request, 'days')).toBe('7');
    expect(paramOf(trendCall.request, 'days')).toBe('7');
    expect(component.period()).toBe(7);
    expect(sevenDayBtn!.getAttribute('aria-pressed')).toBe('true');

    statsCall.flush({ data: stats({ periodDays: 7 }) });
    trendCall.flush({ data: trend });
    ledgerReq().flush({ data: [] });
    fixture.detectChanges();
  });

  it('locks the toolbar while a batch is in flight so the user cannot stack requests', () => {
    open();
    expect(el.querySelectorAll('.db-period__btn[disabled]')).toHaveLength(3);
    expect(el.querySelector('.db-refresh')?.hasAttribute('disabled')).toBe(true);

    flushAnswers();
    expect(el.querySelector('.db-period__btn[disabled]')).toBeNull();
    expect(el.querySelector('.db-refresh')?.textContent).toContain('تحديث');
  });

  it('names the outage at the top of the page and retries on demand', () => {
    open();
    flushErrors('تعذّر الوصول إلى قاعدة البيانات');

    expect(el.querySelector('[role="alert"]')?.textContent).toContain('تعذّر الوصول');
    expect(component.stats()).toBeNull();
    expect(component.trend()).toBeNull();
    expect(component.movements()).toEqual([]);

    el.querySelector<HTMLButtonElement>('.db-error-alert__retry')!.click();
    flushAnswers();
    expect(el.querySelector('[role="alert"]')).toBeNull();
    expect(component.stats()).not.toBeNull();
  });

  it('treats the batch as all-or-nothing so no panel shows a stale window', () => {
    open();
    // Statistics and trend arrive, the ledger does not. Half a dashboard would
    // read as a quiet shop, so the whole view is cleared and the failure stated.
    statsReq().flush({ data: stats() });
    trendReq().flush({ data: trend });
    ledgerReq().flush({}, { status: 500, statusText: 'Error' });
    fixture.detectChanges();

    expect(component.stats()).toBeNull();
    expect(component.movements()).toEqual([]);
    expect(component.error()).toBeTruthy();
    expect(el.querySelector('[role="alert"]')).not.toBeNull();
  });

  it('renders the panels the audit left standing, and none of the ones it removed', () => {
    open();
    flushAnswers();

    ['app-welcome-banner', 'app-stats-overview', 'app-sales-chart', 'app-order-heatmap', 'app-order-status-widget', 'app-stock-alerts-summary', 'app-top-products', 'app-recent-inventory-table', 'app-quick-navigation', 'app-quick-actions'].forEach(
      (tag) => expect(el.querySelector(tag)).not.toBeNull(),
    );
    // §3: no endpoint could ever feed these, so they were deleted, not redesigned.
    expect(el.querySelector('app-lot-control-summary')).toBeNull();
    expect(el.querySelector('app-recent-reviews')).toBeNull();
  });

  it('states on the page that its figures come from the server', () => {
    open();
    flushAnswers();
    expect(el.querySelector('.db-toolbar__hint')?.textContent).toContain('API');
  });
});
