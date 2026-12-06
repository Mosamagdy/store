import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { OrdersComponent } from './orders.component';
import { NotificationService } from '../../../services/notification.service';
import { environment } from '../../../../../environments/environment';

const LIST_URL = `${environment.apiUrl}/admin/orders`;

/**
 * One order in the shape `GET /admin/orders` actually returns — the nested
 * `toOrderView` payload (money under `totals`, the payment pair under
 * `payment`, the recipient under `receiver`, the courier under `shipping`,
 * dates as `placedAt`). `OrderAdminService.mapOrder` is what turns this into
 * the flat `OrderAdminItem` the template binds, so the fixture must stay in
 * wire format: a flat fixture would let the mapper regress unnoticed while the
 * unit tests still passed.
 */
function orderFixture(id: string, over: Record<string, unknown> = {}): any {
  return {
    id,
    orderNumber: `ORD-2026-${id}`,
    status: 'PREPARING',
    payment: { method: 'COD', status: 'PAID', attempts: [] },
    totals: {
      subtotalCents: 24000,
      discountTotalCents: 0,
      shippingCents: 5000,
      totalCents: 29000,
      currency: 'EGP',
    },
    couponCode: null,
    receiver: { name: 'سلمى', phone: `${id}@patient.eg` },
    governorate: 'القاهرة',
    address: { governorate: 'القاهرة', city: 'مدينة نصر', street: 'شارع ٩' },
    shipping: { carrier: null, trackingNumber: null },
    notes: null,
    isGuest: false,
    expiresAt: null,
    placedAt: '2026-11-08T10:00:00.000Z',
    updatedAt: '2026-11-08T10:00:00.000Z',
    items: [{ id: 'i-1', sku: 'ELX-1', name: 'سيروم', unitPriceCents: 12000, finalUnitPriceCents: 12000, lineDiscountCents: 0, quantity: 2, isGift: false, totalCents: 24000 }],
    ...over,
  };
}

describe('OrdersComponent', () => {
  let fixture: ComponentFixture<OrdersComponent>;
  let component: OrdersComponent;
  let httpMock: HttpTestingController;
  let el: HTMLElement;
  let successToast: ReturnType<typeof vi.spyOn>;
  let queryParamMap: BehaviorSubject<ReturnType<typeof convertToParamMap>>;

  const text = () => el.textContent ?? '';
  const listReq = () => httpMock.expectOne((r) => r.url === LIST_URL);
  /** `expectOne` takes the request out of the queue, so a test that inspects it
   * hands the same object back to be answered instead of asking for a second. */
  type ListRequest = ReturnType<typeof listReq>;

  function answerList(req: ListRequest, orders: any[] = [], total = orders.length): void {
    req.flush({ data: orders, meta: { page: 1, limit: 50, total, totalPages: 1 } });
    fixture.detectChanges();
  }

  function flushList(orders: any[] = [], total = orders.length): void {
    answerList(listReq(), orders, total);
  }

  beforeEach(() => {
    queryParamMap = new BehaviorSubject(convertToParamMap({}));
    TestBed.configureTestingModule({
      imports: [OrdersComponent],
      providers: [
        { provide: ActivatedRoute, useValue: { queryParamMap: queryParamMap.asObservable() } },
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });

    fixture = TestBed.createComponent(OrdersComponent);
    component = fixture.componentInstance;
    el = fixture.nativeElement as HTMLElement;
    httpMock = TestBed.inject(HttpTestingController);

    const toasts = TestBed.inject(NotificationService);
    successToast = vi.spyOn(toasts, 'success').mockImplementation(() => 0);
    vi.spyOn(toasts, 'warning').mockImplementation(() => 0);
    vi.spyOn(toasts, 'error').mockImplementation(() => 0);
  });

  afterEach(() => {
    httpMock.match(() => true).forEach((req) => {
      try {
        req.flush({ data: [], meta: { page: 1, limit: 50, total: 0, totalPages: 1 } });
      } catch {
        /* already answered or cancelled */
      }
    });
    vi.restoreAllMocks();
  });

  describe('loading', () => {
    it('asks the server once, for the newest orders, without a search filter', () => {
      fixture.detectChanges();

      const req = listReq();
      expect(req.request.method).toBe('GET');
      expect(req.request.params.get('limit')).toBe('50');
      expect(req.request.params.get('order')).toBe('desc');
      // `search` was the old name: the DTO whitelists `q` and rejects the rest
      // with a 400, which used to empty the table silently.
      expect(req.request.params.has('search')).toBe(false);
      expect(req.request.params.has('q')).toBe(false);
      answerList(req);
      expect(httpMock.match((r) => r.url === LIST_URL).length).toBe(0);
    });

    it('carries the ?q= the page was opened with in the first request', () => {
      // The header search links `/orders?q=ORD-2026-0042`.
      queryParamMap.next(convertToParamMap({ q: 'ORD-2026-0042' }));
      fixture.detectChanges();

      const req = listReq();
      expect(req.request.params.get('q')).toBe('ORD-2026-0042');
      answerList(req);
      expect(el.querySelector<HTMLInputElement>('.search-box input')?.value).toBe('ORD-2026-0042');
    });

    it('re-asks with the new term when the header search moves under an open page', () => {
      fixture.detectChanges();
      flushList([orderFixture('a')]);

      queryParamMap.next(convertToParamMap({ q: 'ORD-2026-0099' }));
      const req = listReq();
      expect(req.request.params.get('q')).toBe('ORD-2026-0099');
      answerList(req);
      expect(component.searchTerm()).toBe('ORD-2026-0099');
    });
  });

  describe('filters', () => {
    it('sends a typed term as q only when the admin asks', () => {
      fixture.detectChanges();
      flushList();

      component.searchTerm.set('  0055  ');
      component.onSearch();
      const req = listReq();
      expect(req.request.params.get('q')).toBe('  0055  ');
      answerList(req);

      // The term travels as the admin typed it (`orders.service.ts` trims it
      // server-side), and typing without asking never reaches the server.
      expect(httpMock.match(() => true).length).toBe(0);
    });

    it('sends the status tab and never the "all" placeholder', () => {
      fixture.detectChanges();

      // The opening request is the "all" tab: `status` must be absent, not
      // literally "all", which the DTO would answer with a 400.
      const all = listReq();
      expect(all.request.params.has('status')).toBe(false);
      answerList(all);

      component.onFilterStatus('DELIVERED');
      const delivered = listReq();
      expect(delivered.request.params.get('status')).toBe('DELIVERED');
      answerList(delivered);
    });

    it('clears the filter and re-reads instead of filtering the loaded rows', () => {
      queryParamMap.next(convertToParamMap({ q: 'ORD-2026-0042' }));
      fixture.detectChanges();
      flushList();

      component.clearSearch();
      const req = listReq();
      expect(req.request.params.has('q')).toBe(false);
      expect(component.searchTerm()).toBe('');
      answerList(req);
    });
  });

  describe('numbers on screen', () => {
    it('reports the server total beside the rows it sent', () => {
      fixture.detectChanges();
      flushList([orderFixture('a'), orderFixture('b')], 317);
      fixture.detectChanges();

      // Regression: a table that showed 50 rows and let the admin believe that
      // was every order in the database.
      expect(text()).toContain('2 من 317');
      expect(text()).toContain('أحدث 50');
    });

    it('names the searched-for term in the empty state', () => {
      queryParamMap.next(convertToParamMap({ q: 'ORD-NOPE' }));
      fixture.detectChanges();
      flushList([], 0);

      expect(text()).toContain('لا طلبات تطابق «ORD-NOPE»');
      expect(text()).not.toContain('لا توجد طلبات تطابق معايير البحث الحالية.');
    });
  });

  describe('failure', () => {
    it('replaces the rows with what the server said and retries on demand', () => {
      fixture.detectChanges();
      flushList([orderFixture('a')]);
      expect(text()).toContain('ORD-2026-a');

      component.loadOrders();
      listReq().flush(
        { error: { code: 'X', message: 'تعذّر الوصول إلى قاعدة البيانات', statusCode: 500 } },
        { status: 500, statusText: 'Error' },
      );
      fixture.detectChanges();

      expect(el.querySelector('.error-banner')?.textContent).toContain('تعذّر الوصول إلى قاعدة البيانات');
      // Yesterday's rows are gone rather than being re-labelled as current.
      expect(el.querySelector('.data-table')).toBeNull();
      expect(component.orders()).toEqual([]);

      el.querySelector<HTMLButtonElement>('.error-banner .link-btn')!.click();
      const retry = listReq();
      expect(retry.request.method).toBe('GET');
      answerList(retry, [orderFixture('a')]);
      expect(el.querySelector('.error-banner')).toBeNull();
      expect(text()).toContain('ORD-2026-a');
    });

    it('falls back to its own message when the failure carries none', () => {
      fixture.detectChanges();
      listReq().error(new ProgressEvent('error'));
      fixture.detectChanges();

      expect(component.error()).toBe('تعذّر تحميل الطلبات من الخادم.');
    });
  });

  describe('writes', () => {
    it('sends the status the row was showing as the concurrency guard', () => {
      fixture.detectChanges();
      flushList([orderFixture('a', { status: 'PREPARING' })]);

      component.onChangeStatus(component.orders()[0], 'SHIPPING');
      const patch = httpMock.expectOne(`${LIST_URL}/a/status`);
      expect(patch.request.method).toBe('PATCH');
      expect(patch.request.body).toEqual({ to: 'SHIPPING', expectedFrom: 'PREPARING' });
      patch.flush({ data: orderFixture('a', { status: 'SHIPPING' }) });

      // The list is re-read from the server instead of being edited in place.
      const reload = listReq();
      expect(reload.request.method).toBe('GET');
      answerList(reload, [orderFixture('a', { status: 'SHIPPING' })]);
      expect(String(successToast.mock.calls.at(-1)?.[0])).toContain('تم تحديث حالة الطلب');
    });

    it('sends nothing when the chosen status is the one already stored', () => {
      fixture.detectChanges();
      flushList([orderFixture('a')]);

      component.onChangeStatus(component.orders()[0], 'PREPARING');
      expect(httpMock.match((r) => r.method === 'PATCH').length).toBe(0);
    });

    it('opens confirm dialog before cancel and only patches after confirm (QA-0061)', () => {
      fixture.detectChanges();
      flushList([orderFixture('a', { status: 'PREPARING' })]);

      component.onChangeStatus(component.orders()[0], 'CANCELLED');
      expect(component.statusConfirmOpen()).toBe(true);
      expect(httpMock.match((r) => r.method === 'PATCH').length).toBe(0);

      component.confirmStatusChange();
      const patch = httpMock.expectOne(`${LIST_URL}/a/status`);
      expect(patch.request.body).toEqual({ to: 'CANCELLED', expectedFrom: 'PREPARING' });
      patch.flush({ data: orderFixture('a', { status: 'CANCELLED' }) });
      answerList(listReq(), [orderFixture('a', { status: 'CANCELLED' })]);
      expect(component.statusConfirmOpen()).toBe(false);
    });
  });
});
