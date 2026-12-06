import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { CustomersComponent } from './customers.component';
import { environment } from '../../../../../environments/environment';

const LIST_URL = `${environment.apiUrl}/admin/customers`;

function customerFixture(id: string, over: Record<string, unknown> = {}): any {
  return {
    id,
    name: `عميل ${id}`,
    email: `${id}@patient.eg`,
    phone: `+2010000000${id}`,
    status: 'ACTIVE',
    createdAt: '2026-10-01T09:00:00.000Z',
    ordersCount: 3,
    totalSpentCents: 74500,
    ...over,
  };
}

describe('CustomersComponent', () => {
  let fixture: ComponentFixture<CustomersComponent>;
  let component: CustomersComponent;
  let httpMock: HttpTestingController;
  let el: HTMLElement;
  let queryParamMap: BehaviorSubject<ReturnType<typeof convertToParamMap>>;

  const text = () => el.textContent ?? '';
  const listReq = () => httpMock.expectOne((r) => r.url === LIST_URL);
  /** `expectOne` removes the request from the queue, so a test that inspects it
   * hands that same request back instead of asking for another one. */
  type ListRequest = ReturnType<typeof listReq>;

  function answerList(req: ListRequest, rows: any[] = [], total = rows.length): void {
    req.flush({ data: rows, meta: { page: 1, limit: 50, total, totalPages: 1 } });
    fixture.detectChanges();
  }

  function answerFailure(req: ListRequest): void {
    req.flush(
      { error: { code: 'X', message: 'انقطع الاتصال بقاعدة البيانات', statusCode: 503 } },
      { status: 503, statusText: 'Error' },
    );
    fixture.detectChanges();
  }

  function flush(rows: any[] = [], total = rows.length): void {
    answerList(listReq(), rows, total);
  }

  beforeEach(() => {
    queryParamMap = new BehaviorSubject(convertToParamMap({}));
    TestBed.configureTestingModule({
      imports: [CustomersComponent],
      providers: [
        { provide: ActivatedRoute, useValue: { queryParamMap: queryParamMap.asObservable() } },
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });

    fixture = TestBed.createComponent(CustomersComponent);
    component = fixture.componentInstance;
    el = fixture.nativeElement as HTMLElement;
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock
      .match(() => true)
      .forEach((req) => {
        try {
          req.flush({ data: [], meta: { page: 1, limit: 50, total: 0, totalPages: 1 } });
        } catch {
          /* already answered */
        }
      });
  });

  it('asks the server for one page of accounts, once, on open', () => {
    fixture.detectChanges();

    const req = listReq();
    expect(req.request.params.get('limit')).toBe('50');
    expect(req.request.params.has('q')).toBe(false);
    answerList(req);
    expect(httpMock.match((r) => r.url === LIST_URL).length).toBe(0);
  });

  it('filters by the ?q= the header search linked here, in the first request', () => {
    queryParamMap.next(convertToParamMap({ q: 'salma@patient.eg' }));
    fixture.detectChanges();

    const req = listReq();
    expect(req.request.params.get('q')).toBe('salma@patient.eg');
    answerList(req, [customerFixture('s')]);
    expect(el.querySelector<HTMLInputElement>('.search-box input')?.value).toBe('salma@patient.eg');
  });

  it('sends the typed term when the admin asks, and nothing before that', () => {
    fixture.detectChanges();
    flush();

    component.searchTerm.set('  +20100000001  ');
    el.querySelector<HTMLButtonElement>('.search-box .btn')!.click();
    const searched = listReq();
    expect(searched.request.params.get('q')).toBe('+20100000001');
    answerList(searched);

    component.clearSearch();
    const cleared = listReq();
    expect(cleared.request.params.has('q')).toBe(false);
    answerList(cleared);
  });

  it('never sends a term the API would reject, whatever was pasted in', () => {
    queryParamMap.next(convertToParamMap({ q: 'ا'.repeat(200) }));
    fixture.detectChanges();

    // `ListCustomersQueryDto` answers a 121-character `q` with a 400.
    const req = listReq();
    expect(req.request.params.get('q')).toHaveLength(120);
    answerList(req);
  });

  it('counts accounts in the database, not the rows it happened to fetch', () => {
    fixture.detectChanges();
    flush(Array.from({ length: 50 }, (_, i) => customerFixture(`c${i}`)), 1284);

    expect(text()).toContain('50 من 1284');
  });

  it('shows a server failure as a failure, with a retry, instead of "no customers"', () => {
    fixture.detectChanges();
    flush([customerFixture('a')], 1);
    expect(text()).toContain('a@patient.eg');

    component.fetchCustomers();
    answerFailure(listReq());

    expect(el.querySelector('.error-banner')?.textContent).toContain('انقطع الاتصال بقاعدة البيانات');
    expect(text()).not.toContain('لا يوجد عملاء مسجلون حالياً.');
    expect(component.customers()).toEqual([]);
    expect(component.total()).toBe(0);

    el.querySelector<HTMLButtonElement>('.error-banner .link-btn')!.click();
    flush([customerFixture('a')], 1);
    expect(el.querySelector('.error-banner')).toBeNull();
    expect(text()).toContain('a@patient.eg');
  });

  it('names the searched term in an empty result set', () => {
    queryParamMap.next(convertToParamMap({ q: 'ghost@patient.eg' }));
    fixture.detectChanges();
    flush([], 0);

    expect(text()).toContain('لا حسابات تطابق «ghost@patient.eg»');
  });

  it('labels a blocked account as blocked, in the blocked colour', () => {
    fixture.detectChanges();
    flush([customerFixture('a'), customerFixture('b', { status: 'BLOCKED' })], 2);

    const badges = [...el.querySelectorAll('.data-table tbody tr .badge')];
    const blocked = badges.find((b) => b.classList.contains('badge--danger'));
    expect(blocked?.textContent?.trim()).toBe('محظور');
    expect(badges.some((b) => b.textContent?.trim() === 'نشط')).toBe(true);
  });

  it('starts with no error and no rows, so nothing is claimed before the server answers', () => {
    expect(component.customers()).toEqual([]);
    expect(component.error()).toBeNull();
    expect(component.loading()).toBe(false);
  });
});
