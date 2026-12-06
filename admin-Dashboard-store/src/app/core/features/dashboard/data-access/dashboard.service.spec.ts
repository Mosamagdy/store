import { TestBed } from '@angular/core/testing';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { HttpRequest, provideHttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { DashboardService } from './dashboard.service';
import { environment } from '../../../../../environments/environment';
import type { DashboardStats, DashboardTrend } from './dashboard.service';

const BASE = environment.apiUrl;

function statsFixture(partial: Partial<DashboardStats> = {}): DashboardStats {
  return {
    periodDays: 30,
    revenueCents: 500_000,
    averageOrderValueCents: 250_000,
    revenueTodayCents: 100_000,
    ordersTodayCount: 2,
    newCustomersPeriod: 3,
    orderCounts: { AWAITING_PAYMENT: 4, PREPARING: 2, DELIVERED: 9, CANCELLED: 1 },
    activeProducts: 40,
    lowStockCount: 6,
    outOfStockCount: 2,
    revenueChangePct: 10,
    ordersChangePct: null,
    topProducts: [],
    lowStockProducts: [],
    generatedAt: '2026-11-09T08:00:00.000Z',
    ...partial,
  } as DashboardStats;
}

function trendFixture(partial: Partial<DashboardTrend> = {}): DashboardTrend {
  return {
    periodDays: 30,
    timezone: 'Africa/Cairo',
    series: [{ date: '2026-11-08', revenueCents: 120_000, orders: 4 }],
    heatmap: [{ weekday: 3, hour: 14, orders: 2 }],
    peak: { weekday: 3, hour: 14, orders: 2 },
    ...partial,
  } as DashboardTrend;
}

describe('DashboardService', () => {
  let service: DashboardService;
  let httpMock: HttpTestingController;

  // Predicate matching: the dashboard endpoints carry `?days=` inside the URL
  // string, so the path has to be compared without it, and a plain string
  // expectation would have to repeat every parameter exactly.
  const pathOf = (req: HttpRequest<unknown>): string => req.url.split('?')[0];
  const paramOf = (req: HttpRequest<unknown>, name: string): string | null =>
    new URL(req.urlWithParams, 'http://dashboard.test').searchParams.get(name);

  const statsReq = () => httpMock.expectOne((r) => pathOf(r) === `${BASE}/admin/dashboard`);
  const trendReq = () =>
    httpMock.expectOne((r) => pathOf(r) === `${BASE}/admin/dashboard/trend`);
  const ledgerReq = () =>
    httpMock.expectOne((r) => pathOf(r) === `${BASE}/admin/inventory/movements`);

  /** Answers the three calls of one dashboard batch. */
  function flush(body?: Partial<{ stats: unknown; trend: unknown; movements: unknown }>): void {
    statsReq().flush({ data: body?.stats ?? statsFixture() });
    trendReq().flush({ data: body?.trend ?? trendFixture() });
    ledgerReq().flush({ data: body?.movements ?? [] });
  }

  /**
   * Fails the batch through one endpoint. `forkJoin` cancels the siblings the
   * instant one errors, so a test may never flush them afterwards — the
   * cancellation is what the browser would really have done.
   */
  function fail(status = 500, body: any = {}): void {
    statsReq().flush(body, { status, statusText: 'Error' });
    // A cancelled request stays in the pending list, so it is dropped here: a
    // later retry must not be matched against the batch that already died.
    httpMock.match(() => true);
  }

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [DashboardService, provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(DashboardService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify({ ignoreCancelled: true }));

  it('starts empty: no numbers, no chart, no error', () => {
    expect(service.stats()).toBeNull();
    expect(service.trend()).toBeNull();
    expect(service.movements()).toEqual([]);
    expect(service.loading()).toBe(false);
    expect(service.error()).toBeNull();
  });

  it('asks for the whole view in one batch, once per endpoint', () => {
    service.loadDashboard().subscribe();

    // Regression: the page fetched `/admin/dashboard` twice, through two services.
    const urls = httpMock
      .match(() => true)
      .map((req) => req.request.urlWithParams)
      .sort();
    expect(urls).toEqual(
      [
        `${BASE}/admin/dashboard?days=30`,
        `${BASE}/admin/dashboard/trend?days=30`,
        `${BASE}/admin/inventory/movements?limit=8`,
      ].sort(),
    );
  });

  it('publishes exactly what the servers returned', async () => {
    const promise = firstValueFrom(service.loadDashboard());
    expect(service.loading()).toBe(true);

    flush({
      movements: [
        {
          id: 'm1',
          at: '2026-11-09T07:00:00.000Z',
          type: 'ADJUST',
          reasonCode: 'ADMIN_ADJUST_IN',
          quantityDelta: 5,
          stockAfter: 55,
          product: { id: 'p1', sku: 'S-1', nameAr: 'صنف' },
        },
      ],
    });
    const payload = await promise;

    expect(payload?.stats?.revenueCents).toBe(500_000);
    expect(service.trend()?.series).toHaveLength(1);
    expect(service.movements()).toHaveLength(1);
    expect(service.loading()).toBe(false);
    expect(service.error()).toBeNull();
    expect(service.generatedAt()).toBe('2026-11-09T08:00:00.000Z');
  });

  it('derives the order totals from the status buckets', async () => {
    const promise = firstValueFrom(service.loadDashboard());
    flush();
    await promise;

    // 4 + 2 + 9 + 1 of every status the API counted.
    expect(service.totalOrders()).toBe(16);
    // Only the statuses that still need work count as pending: 4 + 2.
    expect(service.pendingOrders()).toBe(6);
  });

  it('clears every panel on failure and keeps the server wording', async () => {
    const ok = firstValueFrom(service.loadDashboard());
    flush();
    await ok;
    expect(service.stats()).not.toBeNull();

    const failed = firstValueFrom(service.loadDashboard());
    fail(
      500,
      { error: { code: 'X', message: 'تعذّر الوصول إلى قاعدة البيانات', statusCode: 500 } },
    );
    const result = await failed;

    // Stale numbers are never kept under a fresh headline.
    expect(result).toBeNull();
    expect(service.stats()).toBeNull();
    expect(service.trend()).toBeNull();
    expect(service.movements()).toEqual([]);
    expect(service.error()).toBe('تعذّر الوصول إلى قاعدة البيانات');
    expect(service.loading()).toBe(false);
  });

  it('falls back to a generic message when the error carries none', async () => {
    const promise = firstValueFrom(service.loadDashboard());
    statsReq().error(new ProgressEvent('error'));
    await promise;

    expect(service.error()).toBe('تعذّر تحميل مؤشرات لوحة التحكم من الخادم.');
  });

  it('treats a 200 without a body as a failure, not as zeros', async () => {
    const promise = firstValueFrom(service.loadDashboard());
    statsReq().flush({ data: null });
    trendReq().flush({ data: null });
    ledgerReq().flush({ data: [] });
    const result = await promise;

    expect(result).toBeNull();
    expect(service.stats()).toBeNull();
    expect(service.error()).toBeTruthy();
  });

  it('sends the chosen window to the server instead of slicing locally', async () => {
    const promise = firstValueFrom(service.setPeriod(90));
    expect(service.period()).toBe(90);

    // `expectOne` removes the request from the pending list, so the batch that is
    // inspected here has to be answered from the same handles.
    const statsCall = statsReq();
    const trendCall = trendReq();
    expect(paramOf(statsCall.request, 'days')).toBe('90');
    expect(paramOf(trendCall.request, 'days')).toBe('90');

    statsCall.flush({ data: statsFixture({ periodDays: 90 }) });
    trendCall.flush({ data: trendFixture({ periodDays: 90 }) });
    ledgerReq().flush({ data: [] });
    await promise;

    expect(service.stats()?.periodDays).toBe(90);
  });

  it('drops the previous failure once a retry succeeds', async () => {
    const first = firstValueFrom(service.loadDashboard());
    fail();
    await first;
    expect(service.error()).toBeTruthy();

    const second = firstValueFrom(service.loadDashboard());
    flush();
    await second;
    expect(service.error()).toBeNull();
    expect(service.stats()).not.toBeNull();
  });
});
