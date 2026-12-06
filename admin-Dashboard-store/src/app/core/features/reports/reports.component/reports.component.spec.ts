import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { ReportsComponent } from './reports.component';
import { environment } from '../../../../../environments/environment';
import type { FinancialsReport } from '../data-access/report.service';

const FINANCIALS = `${environment.apiUrl}/admin/dashboard/financials`;
const ORDERS = `${environment.apiUrl}/admin/orders`;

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

const EMPTY_REVENUE_REPORT = reportFixture({
  revenue: {
    statuses: ['PREPARING', 'SHIPPING', 'DELIVERED'],
    ordersCount: 0,
    grossCents: 0,
    discountCents: 0,
    shippingCents: 0,
    netCents: 0,
    averageOrderValueCents: 0,
  },
  orders: {
    total: 0,
    byStatus: {
      AWAITING_PAYMENT: 0,
      PREPARING: 0,
      SHIPPING: 0,
      DELIVERED: 0,
      CANCELLED: 0,
      REFUNDED: 0,
    },
    byPaymentStatus: { PENDING: 0, PAID: 0, FAILED: 0 },
  },
});

function orderFixture(over: Record<string, unknown> = {}): any {
  return {
    id: 'o-1',
    orderNumber: 'ORD-2026-0042',
    status: 'DELIVERED',
    paymentStatus: 'PAID',
    subtotalCents: 40_000,
    discountCents: 5_000,
    shippingCostCents: 1_000,
    totalCents: 36_000,
    currency: 'EGP',
    isGuest: false,
    user: { id: 'u-1', email: 'salma@patient.eg', name: 'سلمى' },
    items: [],
    createdAt: '2026-11-08T10:00:00.000Z',
    updatedAt: '2026-11-08T12:00:00.000Z',
    ...over,
  };
}

describe('ReportsComponent', () => {
  let fixture: ComponentFixture<ReportsComponent>;
  let component: ReportsComponent;
  let httpMock: HttpTestingController;
  let el: HTMLElement;

  const finRead = () => httpMock.expectOne((r) => r.url === FINANCIALS);
  const ordRead = () => httpMock.expectOne((r) => r.url === ORDERS);

  /** Answers the two reads the page opens with. */
  const answer = (
    report: FinancialsReport = reportFixture(),
    rows: any[] = [orderFixture()],
  ): void => {
    finRead().flush({ data: report });
    ordRead().flush({ data: rows, meta: { total: rows.length, page: 1, limit: 50 } });
    fixture.detectChanges();
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ReportsComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();

    fixture = TestBed.createComponent(ReportsComponent);
    component = fixture.componentInstance;
    el = fixture.nativeElement as HTMLElement;
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.match(() => true).forEach((r) => r.flush({ data: [] }));
    httpMock.verify();
    vi.restoreAllMocks();
  });

  describe('what the page asks for', () => {
    it('asks the aggregates endpoint and the invoice list for the same window', () => {
      fixture.detectChanges();

      const money = finRead();
      const ledger = ordRead();
      expect(money.request.params.get('from')).toBeTruthy();
      expect(money.request.params.get('to')).toBeTruthy();
      expect(ledger.request.params.get('from')).toBe(money.request.params.get('from'));
      expect(ledger.request.params.get('to')).toBe(money.request.params.get('to'));
      expect(ledger.request.params.get('limit')).toBe('50');
      expect(ledger.request.params.get('order')).toBe('desc');

      money.flush({ data: reportFixture() });
      ledger.flush({ data: [orderFixture()], meta: { total: 7, page: 1, limit: 50 } });
      fixture.detectChanges();

      expect(component.orders().length).toBe(1);
    });

    it('sends a new window to the server instead of trimming the rows it already has', () => {
      fixture.detectChanges();
      const monthRead = finRead();
      const monthFrom = new Date(monthRead.request.params.get('from') as string);
      monthRead.flush({ data: reportFixture() });
      ordRead().flush({ data: [], meta: { total: 0, page: 1, limit: 50 } });

      component.setRange('today');
      const dayRead = finRead();
      const dayFrom = new Date(dayRead.request.params.get('from') as string);
      dayRead.flush({ data: reportFixture() });
      ordRead().flush({ data: [], meta: { total: 0, page: 1, limit: 50 } });
      fixture.detectChanges();

      // "Today" starts at local midnight, later than the 30-day window.
      expect(dayFrom.getTime()).toBeGreaterThan(monthFrom.getTime());
      expect(dayFrom.getHours()).toBe(0);
      expect(dayFrom.getMinutes()).toBe(0);
    });

    it('drops the bounds entirely for "all periods"', () => {
      fixture.detectChanges();
      answer();

      component.setRange('all');
      const money = finRead();
      const ledger = ordRead();
      expect(money.request.params.has('from')).toBe(false);
      expect(money.request.params.has('to')).toBe(false);
      expect(ledger.request.params.has('from')).toBe(false);
      expect(ledger.request.params.has('to')).toBe(false);
      money.flush({ data: reportFixture() });
      ledger.flush({ data: [], meta: { total: 0, page: 1, limit: 50 } });
    });

    it('does not read twice when the admin presses the period already shown', () => {
      fixture.detectChanges();
      answer();

      component.setRange('month');
      expect(httpMock.match((r) => r.url === FINANCIALS).length).toBe(0);
    });
  });

  describe('what the page states', () => {
    it('shows the server aggregates in pounds', () => {
      fixture.detectChanges();
      answer();

      expect(el.textContent).toContain('1,080.00'); // net
      expect(el.textContent).toContain('1,200.00'); // gross
      expect(el.textContent).toContain('150.00'); // discounts
      expect(el.textContent).toContain('30.00'); // shipping
      expect(el.textContent).toContain('360'); // AOV, whole pounds
    });

    it('says the money covers the whole window while the table lists a preview', () => {
      fixture.detectChanges();
      answer(reportFixture(), [orderFixture(), orderFixture({ id: 'o-2' })]);

      // 7 invoices in the period, 2 rows on screen.
      expect(el.textContent).toContain('من إجمالي 7 طلب في الفترة');
      const footnote = el.querySelector('.table-footnote');
      expect(footnote?.textContent).toContain('الأرقام المالية أعلاه يحسبها الخادم');
      expect(footnote?.textContent).toContain('أحدث 2 فاتورة');
    });

    it('shows which orders the revenue figure counts', () => {
      fixture.detectChanges();
      answer();

      expect(el.textContent).toContain('على 3 طلب مُدرّ للمبيعات');
      expect(el.textContent).toContain('طلبات قيد التجهيز أو الشحن أو التسليم');
    });

    it('reads a window with no sale as a dash with a reason, not as a silent zero', () => {
      fixture.detectChanges();
      answer(EMPTY_REVENUE_REPORT, []);

      expect(component.avgOrderValueEgp()).toBeNull();
      expect(el.textContent).toContain('لا يوجد طلب مُدرّ للمبيعات في هذه الفترة');
      expect(el.textContent).toContain('لا توجد فواتير أُنشئت خلال الفترة المحددة.');
    });

    it('separates money collected from money still owed', () => {
      fixture.detectChanges();
      answer();

      expect(el.textContent).toContain('مدفوع: 5');
      expect(el.textContent).toContain('بانتظار التحصيل: 2');
      expect(el.textContent).toContain('تحصيل فاشل: 0');
    });

    it('writes the payment status the API sent, in the admin\'s words', () => {
      fixture.detectChanges();
      answer(reportFixture(), [
        orderFixture({ id: 'o-2', paymentStatus: 'PENDING' }),
        orderFixture({ id: 'o-3', paymentStatus: 'FAILED' }),
      ]);

      const pills = Array.from(el.querySelectorAll('.status-pill')).map((p) =>
        p.textContent?.trim(),
      );
      expect(pills).toContain('بانتظار التحصيل');
      expect(pills).toContain('تحصيل فاشل');
      // A pending invoice must not be labelled with the paid-outcome word.
      expect(pills).not.toContain('غير مسدد');
    });
  });

  describe('when the server does not answer', () => {
    it('names a failed money read instead of drawing cards of zeroes', () => {
      fixture.detectChanges();

      finRead().flush(
        {
          error: {
            code: 'INTERNAL_ERROR',
            message: 'تعذّر الوصول إلى قاعدة البيانات',
            statusCode: 500,
          },
        },
        { status: 500, statusText: 'Internal Server Error' },
      );
      ordRead().flush({ data: [], meta: { total: 0, page: 1, limit: 50 } });
      fixture.detectChanges();

      expect(el.querySelector('.kpi-grid')).toBeNull();
      expect(el.querySelector('[role="alert"]')?.textContent).toContain(
        'تعذّر الوصول إلى قاعدة البيانات',
      );
      expect(component.error()).toBe('تعذّر الوصول إلى قاعدة البيانات');
    });

    it('says the ledger could not be read rather than that the period was empty', () => {
      fixture.detectChanges();
      finRead().flush({ data: reportFixture() });
      ordRead().error(new ProgressEvent('error'));
      fixture.detectChanges();

      expect(component.error()).toBe('تعذّر تحميل الطلبات من الخادم.');
      expect(el.querySelector('[role="alert"]')?.textContent).toContain(
        'تعذّر تحميل الطلبات من الخادم.',
      );
      expect(el.textContent).toContain('لم يُقرأ سجل الفواتير');
      expect(el.textContent).not.toContain('لا توجد فواتير أُنشئت خلال الفترة المحددة.');
    });

    it('re-asks both endpoints when the admin presses retry', () => {
      fixture.detectChanges();
      finRead().error(new ProgressEvent('error'));
      ordRead().error(new ProgressEvent('error'));
      fixture.detectChanges();

      el.querySelector<HTMLButtonElement>('[role="alert"] .link-btn')?.click();
      answer();

      expect(component.error()).toBeNull();
      expect(component.revenue()?.netCents).toBe(108_000);
      expect(component.orders().length).toBe(1);
    });
  });

  describe('handing the ledger over', () => {
    let downloads: string[];
    const createObjectURL = (URL as any).createObjectURL;
    const revokeObjectURL = (URL as any).revokeObjectURL;

    afterEach(() => {
      (URL as any).createObjectURL = createObjectURL;
      (URL as any).revokeObjectURL = revokeObjectURL;
    });

    const stubDownload = (): void => {
      downloads = [];
      (URL as any).createObjectURL = () => 'blob:report';
      (URL as any).revokeObjectURL = (): void => {};
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
        this: HTMLAnchorElement,
      ) {
        downloads.push(this.download);
      });
    };

    it('names the file for the invoices it really contains', () => {
      stubDownload();
      fixture.detectChanges();
      answer(reportFixture(), [orderFixture(), orderFixture({ id: 'o-2' })]);

      component.exportFinancialCsv();

      // 7 invoices in the window, 2 in the file: the name must not promise 7.
      expect(downloads).toEqual(['ledger-month-2-invoices.csv']);
    });

    it('offers nothing when there is not a single invoice to hand over', () => {
      stubDownload();
      fixture.detectChanges();
      answer(EMPTY_REVENUE_REPORT, []);

      component.exportFinancialCsv();
      expect(downloads).toEqual([]);
      expect(el.querySelector<HTMLButtonElement>('.btn--primary')?.disabled).toBe(true);
    });
  });
});
