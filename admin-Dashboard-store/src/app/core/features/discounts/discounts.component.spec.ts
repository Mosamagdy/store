import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { DiscountsComponent } from './discounts.component';
import { NotificationService } from '../../services/notification.service';
import { environment } from '../../../../environments/environment';

const COUPONS = `${environment.apiUrl}/admin/coupons`;
const DISCOUNTS = `${environment.apiUrl}/admin/discounts`;
const OFFERS = `${environment.apiUrl}/admin/offers`;

function couponFixture(over: Record<string, unknown> = {}): any {
  return {
    id: 'c-1',
    code: 'EXIR10',
    type: 'PERCENT',
    value: 10,
    maxDiscountCents: 10000,
    startsAt: '2026-11-01T00:00:00.000Z',
    endsAt: null,
    isActive: true,
    usageLimit: 50,
    perUserLimit: null,
    minSubtotalCents: 20000,
    firstOrderOnly: false,
    redemptionCount: 3,
    createdAt: '2026-11-01T00:00:00.000Z',
    ...over,
  };
}

describe('DiscountsComponent', () => {
  let fixture: ComponentFixture<DiscountsComponent>;
  let component: DiscountsComponent;
  let httpMock: HttpTestingController;
  let el: HTMLElement;
  let successToast: ReturnType<typeof vi.spyOn>;

  const get = (url: string) =>
    httpMock.expectOne((r) => r.url === url && r.method === 'GET');
  const answer = (req: ReturnType<typeof get>, rows: any[] = []): void => {
    req.flush({ data: rows });
    fixture.detectChanges();
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [DiscountsComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();

    fixture = TestBed.createComponent(DiscountsComponent);
    component = fixture.componentInstance;
    el = fixture.nativeElement as HTMLElement;
    httpMock = TestBed.inject(HttpTestingController);

    const toasts = TestBed.inject(NotificationService);
    successToast = vi.spyOn(toasts, 'success').mockImplementation(() => 0);
    vi.spyOn(toasts, 'warning').mockImplementation(() => 0);
    vi.spyOn(toasts, 'error').mockImplementation(() => 0);
  });

  afterEach(() => {
    httpMock.match(() => true).forEach((r) => r.flush({ data: [] }));
    httpMock.verify();
    vi.restoreAllMocks();
  });

  describe('reading', () => {
    it('opens on the coupons tab and asks the server for them once', () => {
      fixture.detectChanges();

      const req = get(COUPONS);
      expect(req.request.method).toBe('GET');
      answer(req, [couponFixture()]);

      expect(component.coupons().length).toBe(1);
      expect(el.textContent).toContain('EXIR10');
    });

    it('asks the endpoint that belongs to the tab the admin chose', () => {
      fixture.detectChanges();
      answer(get(COUPONS));

      component.setTab('discounts');
      answer(get(DISCOUNTS), [
        { id: 'd-1', name: 'خصم المختبر', type: 'PERCENT', value: 15, startsAt: '', endsAt: '', isActive: true, products: [], createdAt: '' },
      ]);

      component.setTab('offers');
      answer(get(OFFERS), [
        { id: 'o-1', name: 'باقة التحاليل', type: 'BUNDLE', startsAt: '', endsAt: null, isActive: true, items: [], createdAt: '' },
      ]);

      expect(component.discounts().length).toBe(1);
      expect(component.offers().length).toBe(1);
    });

    it('names a failed read instead of showing "no coupons" over it', () => {
      fixture.detectChanges();

      get(COUPONS).flush(
        { error: { code: 'INTERNAL_ERROR', message: 'تعذّر الوصول إلى قاعدة البيانات', statusCode: 500 } },
        { status: 500, statusText: 'Internal Server Error' },
      );
      fixture.detectChanges();

      expect(component.coupons()).toEqual([]);
      const banner = el.querySelector('[role="alert"]');
      expect(banner?.textContent).toContain('تعذّر الوصول إلى قاعدة البيانات');
      // The tables and their "لا توجد كوبونات مسجلة حالياً" sentence are gone:
      // an outage is not an empty store.
      expect(el.querySelector('.table-container')).toBeNull();
      expect(el.textContent).not.toContain('لا توجد كوبونات مسجلة');
    });

    it('asks again when the admin presses retry on the failure', () => {
      fixture.detectChanges();
      get(COUPONS).error(new ProgressEvent('error'));
      fixture.detectChanges();

      expect(component.error()).toBe('تعذّر تحميل أكواد الكوبونات من الخادم.');

      el.querySelector<HTMLButtonElement>('[role="alert"] .link-btn')?.click();
      answer(get(COUPONS), [couponFixture()]);

      expect(component.error()).toBeNull();
      expect(component.coupons().length).toBe(1);
    });

    it('drops rows a previous answer held when a later read fails', () => {
      fixture.detectChanges();
      answer(get(COUPONS), [couponFixture(), couponFixture({ id: 'c-2' })]);
      expect(component.coupons().length).toBe(2);

      component.setTab('coupons');
      get(COUPONS).flush({}, { status: 503, statusText: 'Unavailable' });

      // Yesterday's rows under today's error read like a live table.
      expect(component.coupons()).toEqual([]);
      expect(component.error()).toBe('تعذّر تحميل أكواد الكوبونات من الخادم.');
    });
  });

  describe('writing', () => {
    it('sends money in cents and the code upper case, then reads the list back', () => {
      fixture.detectChanges();
      answer(get(COUPONS));

      component.openCouponDialog();
      component.couponCode.set('ramadan25');
      component.couponType.set('PERCENT');
      component.couponValue.set(25);
      component.couponMinSubtotal.set(400);
      component.couponMaxDiscount.set(150);
      component.couponUsageLimit.set(100);
      component.saveCoupon();

      const post = httpMock.expectOne((r) => r.url === COUPONS && r.method === 'POST');
      expect(post.request.body).toMatchObject({
        code: 'RAMADAN25',
        type: 'PERCENT',
        value: 25,
        minSubtotalCents: 40000,
        maxDiscountCents: 15000,
        usageLimit: 100,
        isActive: true,
      });
      post.flush({ data: couponFixture({ id: 'c-9', code: 'RAMADAN25' }) });

      // The table is the server's answer, never the form's contents.
      const reread = get(COUPONS);
      answer(reread, [couponFixture({ id: 'c-9', code: 'RAMADAN25' })]);
      expect(component.coupons()[0].id).toBe('c-9');
      expect(successToast).toHaveBeenCalled();
    });

    it('rounds fractional EGP to integer cents (QA-0072)', () => {
      fixture.detectChanges();
      answer(get(COUPONS));

      component.openCouponDialog();
      component.couponCode.set('FRAC01');
      component.couponType.set('FIXED');
      component.couponValue.set(10);
      component.couponMinSubtotal.set(99.995);
      component.couponMaxDiscount.set(12.345);
      component.saveCoupon();

      const post = httpMock.expectOne((r) => r.url === COUPONS && r.method === 'POST');
      expect(post.request.body.minSubtotalCents).toBe(10000);
      expect(post.request.body.maxDiscountCents).toBe(1235);
      expect(Number.isInteger(post.request.body.minSubtotalCents)).toBe(true);
      expect(Number.isInteger(post.request.body.maxDiscountCents)).toBe(true);
      post.flush({ data: couponFixture({ id: 'c-frac', code: 'FRAC01' }) });
      answer(get(COUPONS), [couponFixture({ id: 'c-frac', code: 'FRAC01' })]);
    });

    it('refuses to send a coupon with no code', () => {
      fixture.detectChanges();
      answer(get(COUPONS));

      component.openCouponDialog();
      component.couponCode.set('   ');
      component.saveCoupon();

      expect(httpMock.match((r) => r.method === 'POST').length).toBe(0);
    });

    it('asks the API to flip the flag and re-reads, instead of changing the row locally', () => {
      fixture.detectChanges();
      answer(get(COUPONS), [couponFixture({ isActive: true })]);

      component.toggleCouponActive(component.coupons()[0]);

      const patch = httpMock.expectOne(`${COUPONS}/c-1`);
      expect(patch.request.method).toBe('PATCH');
      expect(patch.request.body).toEqual({ isActive: false });
      patch.flush({ data: couponFixture({ isActive: false }) });

      const reread = get(COUPONS);
      answer(reread, [couponFixture({ isActive: false })]);
      expect(component.coupons()[0].isActive).toBe(false);
    });

    it('deletes only after the admin confirms, and reads the truth back', () => {
      fixture.detectChanges();
      answer(get(COUPONS), [couponFixture()]);
      vi.spyOn(window, 'confirm').mockReturnValue(true);

      component.deleteCoupon(couponFixture());

      const del = httpMock.expectOne((r) => r.url === `${COUPONS}/c-1` && r.method === 'DELETE');
      del.flush({});
      answer(get(COUPONS), []);
      expect(component.coupons()).toEqual([]);
    });

    it('sends nothing when the admin cancels the deletion', () => {
      fixture.detectChanges();
      answer(get(COUPONS), [couponFixture()]);
      vi.spyOn(window, 'confirm').mockReturnValue(false);

      component.deleteCoupon(couponFixture());

      expect(httpMock.match((r) => r.method === 'DELETE').length).toBe(0);
      expect(component.coupons().length).toBe(1);
    });
  });
});
