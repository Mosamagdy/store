import { TestBed } from '@angular/core/testing';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideHttpClient } from '@angular/common/http';
import { ReportService, FinancialsReport } from './report.service';
import { environment } from '../../../../../environments/environment';

const URL = `${environment.apiUrl}/admin/dashboard/financials`;

function reportFixture(over: Partial<FinancialsReport> = {}): FinancialsReport {
  return {
    range: { from: null, to: null },
    revenue: {
      statuses: ['PREPARING', 'SHIPPING', 'DELIVERED'],
      ordersCount: 3,
      grossCents: 120_000,
      discountCents: 15_000,
      shippingCents: 3_000,
      netCents: 108_000,
      averageOrderValueCents: 36_000,
    },
    orders: {
      total: 7,
      byStatus: {
        AWAITING_PAYMENT: 0,
        PREPARING: 1,
        SHIPPING: 0,
        DELIVERED: 2,
        CANCELLED: 4,
        REFUNDED: 0,
      },
      byPaymentStatus: { PENDING: 2, PAID: 5, FAILED: 0 },
    },
    generatedAt: '2026-11-10T09:00:00.000Z',
    ...over,
  };
}

describe('ReportService', () => {
  let service: ReportService;
  let httpMock: HttpTestingController;

  const req = () => httpMock.expectOne((r) => r.url === URL);

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(ReportService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('makes no claim about the money before the server has answered', () => {
    expect(service.report()).toBeNull();
    expect(service.error()).toBeNull();

    service.fetchFinancials().subscribe();
    expect(service.report()).toBeNull();
    expect(service.loading()).toBe(true);

    req().flush({ data: reportFixture() });
    expect(service.loading()).toBe(false);
  });

  it('hands over the window as bounds and reads the aggregates back', () => {
    service
      .fetchFinancials({
        from: '2026-11-01T00:00:00.000Z',
        to: '2026-11-09T00:00:00.000Z',
      })
      .subscribe();

    const read = req();
    expect(read.request.params.get('from')).toBe('2026-11-01T00:00:00.000Z');
    expect(read.request.params.get('to')).toBe('2026-11-09T00:00:00.000Z');

    read.flush({
      data: reportFixture({
        range: {
          from: '2026-11-01T00:00:00.000Z',
          to: '2026-11-09T00:00:00.000Z',
        },
      }),
    });

    expect(service.report()?.revenue.netCents).toBe(108_000);
    expect(service.report()?.orders.total).toBe(7);
    expect(service.report()?.orders.byPaymentStatus['PAID']).toBe(5);
  });

  it('leaves "all periods" without bounds instead of inventing a start date', () => {
    service.fetchFinancials().subscribe();

    const read = req();
    expect(read.request.params.has('from')).toBe(false);
    expect(read.request.params.has('to')).toBe(false);
    read.flush({ data: reportFixture() });
  });

  it('names a failed read and drops the figures it had shown', () => {
    service.fetchFinancials().subscribe();
    req().flush({ data: reportFixture() });
    expect(service.report()?.revenue.netCents).toBe(108_000);

    service.fetchFinancials({ from: '2026-11-09T00:00:00.000Z' }).subscribe();
    req().flush(
      {
        error: {
          code: 'INTERNAL_ERROR',
          message: 'تعذّر الوصول إلى قاعدة البيانات',
          statusCode: 500,
        },
      },
      { status: 500, statusText: 'Internal Server Error' },
    );

    // Yesterday's totals under today's failure would read as a live report.
    expect(service.report()).toBeNull();
    expect(service.error()).toBe('تعذّر الوصول إلى قاعدة البيانات');
    expect(service.loading()).toBe(false);
  });

  it('says which figures are missing when the server gives no words', () => {
    service.fetchFinancials().subscribe();
    req().error(new ProgressEvent('error'));

    expect(service.error()).toBe('تعذّر تحميل الأرقام المالية من الخادم.');
    expect(service.report()).toBeNull();
  });

  it('treats an envelope with no report as a failure, not as a period of zero sales', () => {
    service.fetchFinancials().subscribe();
    req().flush({});

    expect(service.report()).toBeNull();
    expect(service.error()).toBe('تعذّر تحميل الأرقام المالية من الخادم.');
  });

  it('forgets the previous message while a retry is in flight', () => {
    service.fetchFinancials().subscribe();
    req().error(new ProgressEvent('error'));
    expect(service.error()).not.toBeNull();

    service.fetchFinancials().subscribe();
    expect(service.error()).toBeNull();
    expect(service.loading()).toBe(true);
    req().flush({ data: reportFixture() });
    expect(service.error()).toBeNull();
    expect(service.report()?.revenue.ordersCount).toBe(3);
  });
});
