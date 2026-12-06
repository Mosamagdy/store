import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { HeaderComponent } from './header.component';
import { AdminInboxService } from '../data-access/admin-inbox.service';
import { AuthService } from '../../services/auth.service';
import { NotificationService } from '../../services/notification.service';
import { environment } from '../../../../environments/environment';
import type { AdminNotificationRow } from '../../models/interfaces/admin-notification.interface';
import type { SearchHit } from '../../models/interfaces/search.interface';

const API = environment.apiUrl;
const COUNT_URL = `${API}/admin/notifications/unread-count`;
const LIST_URL = `${API}/admin/notifications`;
const SEARCH_URL = `${API}/admin/search`;
const DEBOUNCE = 250;
const POLL = 60_000;

/**
 * A page to navigate to: the router only fires `NavigationEnd` for a URL some
 * route matches, and the breadcrumb test needs a real landing.
 */
@Component({ selector: 'x-blank', template: '', standalone: true })
class BlankComponent {}

function rowFixture(partial: Partial<AdminNotificationRow> = {}): AdminNotificationRow {
  return {
    id: 'n-1',
    event: 'LOW_STOCK',
    title: 'مخزون منخفض: EXR-SRM-008',
    body: 'بقيت وحدتان من حدّ 10',
    severity: 'WARNING',
    link: '/products?q=EXR-SRM-008',
    refType: 'Product',
    refId: 'p-1',
    isRead: false,
    // Two minutes before the clock the component reads, so the age label is
    // predictable without waiting for anything.
    createdAt: new Date(Date.now() - 2 * 60_000).toISOString(),
    ...partial,
  };
}

function hitFixture(partial: Partial<SearchHit> = {}): SearchHit {
  return {
    id: 'o-1',
    type: 'ORDER',
    title: 'ORD-2026-0042',
    subtitle: 'سلمى · 320 ج.م · PREPARING',
    route: '/orders?q=ORD-2026-0042',
    ...partial,
  };
}

describe('HeaderComponent', () => {
  let fixture: ComponentFixture<HeaderComponent> | undefined;
  let el: HTMLElement;
  let httpMock: HttpTestingController;
  let router: Router;
  let inbox: AdminInboxService;
  let toasts: NotificationService;

  /**
   * Builds the header and answers the unread-count request it fires on init.
   *
   * The clock is fake by default here, because the bell runs one repeating
   * timer: with real timers the poll would fire whenever the suite happened to
   * be slow, and a test could never tell a stale badge from a fresh one.
   */
  function mount(unread: number | null = 3, fakeClock = true): void {
    if (fakeClock) vi.useFakeTimers();
    fixture = TestBed.createComponent(HeaderComponent);
    el = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    answerCount(unread);
  }

  /** Answers every unread-count request that is outstanding. */
  function answerCount(unread: number | null): void {
    httpMock
      .match((r) => r.url === COUNT_URL)
      .forEach((req) => {
        if (unread === null) req.error(new ProgressEvent('error'));
        else req.flush({ data: { unreadCount: unread } });
      });
    detect();
  }

  /** Answers every outstanding inbox-list request with one page of rows. */
  function answerInbox(
    rows: AdminNotificationRow[],
    unread = rows.filter((r) => !r.isRead).length,
    total = rows.length,
  ): void {
    httpMock
      .match((r) => r.url === LIST_URL)
      .forEach((req) =>
        req.flush({
          data: rows,
          meta: { page: 1, limit: 15, total, totalPages: Math.ceil(total / 15) || 1, unreadCount: unread },
        }),
      );
    detect();
  }

  /** Opens the bell and answers the inbox request it makes. */
  function openBell(
    rows: AdminNotificationRow[],
    unread = rows.filter((r) => !r.isRead).length,
    total = rows.length,
  ): void {
    component().toggleBell();
    detect();
    answerInbox(rows, unread, total);
  }

  /** Types into the search box, waits out the debounce, answers with hits. */
  function searchFor(hits: SearchHit[], term = 'vitamin'): void {
    const input = el.querySelector<HTMLInputElement>('.global-search-input')!;
    input.value = term;
    input.dispatchEvent(new Event('input'));
    vi.advanceTimersByTime(DEBOUNCE);

    httpMock.expectOne((r) => r.url === SEARCH_URL).flush({
      data: hits,
      meta: { query: term, total: hits.length, perType: 5 },
    });
    detect();
  }

  function component(): HeaderComponent {
    return fixture!.componentInstance;
  }

  function detect(): void {
    fixture!.detectChanges();
  }

  beforeEach(async () => {
    await TestBed.resetTestingModule()
      .configureTestingModule({
        imports: [HeaderComponent],
        providers: [
          provideRouter([{ path: '**', component: BlankComponent }]),
          provideHttpClient(),
          provideHttpClientTesting(),
        ],
      })
      .compileComponents();

    httpMock = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    inbox = TestBed.inject(AdminInboxService);
    toasts = TestBed.inject(NotificationService);

    // Toasts would each schedule a dismissal timer and the assertions only need
    // to know that a message was raised, so the service is spied, not mounted.
    vi.spyOn(toasts, 'success').mockImplementation(() => 0);
    vi.spyOn(toasts, 'info').mockImplementation(() => 0);
    vi.spyOn(toasts, 'error').mockImplementation(() => 0);

    TestBed.inject(AuthService).currentUser.set({
      id: 'u1',
      email: 'head@lab.eg',
      role: 'ADMIN',
      isGuest: false,
      name: 'هدى مصطفى',
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    fixture?.destroy();
  });

  describe('identity', () => {
    it('greets the signed-in admin from the account, not a hardcoded name', () => {
      mount();
      expect(el.querySelector('.user-name')?.textContent?.trim()).toBe('هدى مصطفى');
      expect(el.querySelector('.user-role')?.textContent).toContain('مدير النظام');
    });
  });

  describe('unread badge', () => {
    it('shows the number the server counted', () => {
      mount(7);
      expect(el.querySelector('.badge-dot')?.textContent?.trim()).toBe('7');
      expect(el.querySelector('.btn-notifications')?.getAttribute('aria-label')).toContain('7');
    });

    it('shows no badge when the server says zero', () => {
      mount(0);
      expect(el.querySelector('.badge-dot')).toBeNull();
      expect(el.querySelector('.btn-notifications')?.getAttribute('aria-label')).toContain('لا جديد');
    });

    it('caps a four-figure inbox at 99+ rather than overflowing the dot', () => {
      mount(140);
      expect(el.querySelector('.badge-dot')?.textContent?.trim()).toBe('99+');
    });

    it('says the count is unavailable when the request fails', () => {
      mount(null);
      // No invented number: the dot is the "!" marker, never a count the
      // server refused to answer.
      const dot = el.querySelector('.badge-dot');
      expect(dot?.textContent?.trim()).toBe('!');
      expect(dot?.classList.contains('badge-dot--unavailable')).toBe(true);
      expect(el.querySelector('.btn-notifications')?.getAttribute('aria-label')).toContain('تعذّر');
      expect(el.querySelector('.realtime-status-pill')?.getAttribute('data-state')).toBe('stale');
      expect(el.querySelector('.sync-text')?.textContent).toContain('تعذّر قراءة عدد الإشعارات');
    });

    it('retries the badge through the sub-bar button', () => {
      mount(null);
      el.querySelector<HTMLButtonElement>('.realtime-status-pill .link-btn')!.click();
      detect();

      answerCount(4);
      expect(el.querySelector('.badge-dot')?.textContent?.trim()).toBe('4');
      expect(inbox.countUnavailable()).toBe(false);
    });

    it('polls the count again once the interval elapses', () => {
      mount(2);
      vi.advanceTimersByTime(POLL);

      httpMock.expectOne(COUNT_URL).flush({ data: { unreadCount: 5 } });
      detect();
      expect(el.querySelector('.badge-dot')?.textContent?.trim()).toBe('5');
    });

    it('re-reads the inbox on a poll only while the bell is open', () => {
      mount(1);
      openBell([rowFixture()]);

      // Open bell: the poll refreshes the list the admin is looking at.
      vi.advanceTimersByTime(POLL);
      expect(httpMock.match((r) => r.url === LIST_URL).length).toBe(1);

      // Closed bell: the poll pays for the cheap count only.
      component().closeBell();
      vi.advanceTimersByTime(POLL);
      expect(httpMock.match((r) => r.url === LIST_URL).length).toBe(0);
      expect(httpMock.match((r) => r.url === COUNT_URL).length).toBe(2);
    });
  });

  describe('inbox panel', () => {
    it('asks the server for rows only when the bell is opened', () => {
      mount();
      expect(httpMock.match((r) => r.url === LIST_URL).length).toBe(0);

      openBell([rowFixture(), rowFixture({ id: 'n-2', title: 'طلب جديد ORD-2026-0043' })]);

      const rows = el.querySelectorAll('.inbox-item');
      expect(rows.length).toBe(2);
      expect(rows[0].textContent).toContain('مخزون منخفض: EXR-SRM-008');
      expect(rows[0].getAttribute('data-severity')).toBe('WARNING');
      // Two minutes old, measured against the server timestamp — not the string
      // 'منذ دقيقة' the header used to print whatever the row said.
      expect(rows[0].textContent).toContain('منذ دقيقتين');
    });

    it('labels severity in Arabic and reports what is shown of the total', () => {
      mount();
      openBell([rowFixture({ severity: 'CRITICAL' })], 1, 38);

      expect(el.querySelector('.inbox-item__meta')?.textContent).toContain('حرج');
      expect(el.querySelector('.popover-foot')?.textContent).toContain('عرض 1 من 38');
    });

    it('renders an honest empty state when the inbox really is empty', () => {
      mount();
      openBell([]);
      expect(el.querySelector('.inbox-item')).toBeNull();
      expect(el.querySelector('.popover-state')?.textContent).toContain('لا إشعارات هنا');
    });

    it('marks a row read on the server before navigating to its link', () => {
      mount();
      const navigate = vi.spyOn(router, 'navigateByUrl');
      // 3 unread in the database, 1 of them on this page: the badge follows the
      // server's total, so reading one row moves it 3 → 2.
      openBell([rowFixture()], 3);

      el.querySelector<HTMLButtonElement>('.inbox-item__btn')!.click();
      const patch = httpMock.expectOne(`${LIST_URL}/n-1/read`);
      expect(patch.request.method).toBe('PATCH');
      patch.flush({ data: rowFixture({ isRead: true }) });
      detect();

      expect(navigate).toHaveBeenCalledWith('/products?q=EXR-SRM-008');
      // The badge was 3 before this row was read, so it must now say 2.
      expect(el.querySelector('.badge-dot')?.textContent?.trim()).toBe('2');
    });

    it('does not navigate when the row carries no link', () => {
      mount();
      const navigate = vi.spyOn(router, 'navigateByUrl');
      openBell([rowFixture({ link: null })]);

      el.querySelector<HTMLButtonElement>('.inbox-item__btn')!.click();
      httpMock.expectOne(`${LIST_URL}/n-1/read`).flush({
        data: rowFixture({ isRead: true, link: null }),
      });
      detect();

      expect(navigate).not.toHaveBeenCalled();
    });

    it('leaves the dot and the unread tag alone when the read request fails', () => {
      mount(3);
      const navigate = vi.spyOn(router, 'navigateByUrl');
      openBell([rowFixture()], 3);

      el.querySelector<HTMLButtonElement>('.inbox-item__btn')!.click();
      httpMock.expectOne(`${LIST_URL}/n-1/read`).error(new ProgressEvent('error'));
      detect();

      // Nothing advanced: the database never recorded the read, so the header
      // keeps the list and the badge exactly where they were and the row can be
      // pressed again.
      expect(el.querySelector('.badge-dot')?.textContent?.trim()).toBe('3');
      expect(el.querySelector('.unread-tag')).not.toBeNull();
      expect(component().isBellOpen()).toBe(true);
      expect(navigate).not.toHaveBeenCalled();
    });

    it('re-queries with state=unread when the unread tab is pressed', () => {
      mount();
      openBell([rowFixture()]);

      const tabs = el.querySelectorAll<HTMLButtonElement>('.popover-tabs button');
      expect(tabs.length).toBe(2);
      tabs[1].click();

      const req = httpMock.expectOne((r) => r.url === LIST_URL);
      expect(req.request.params.get('state')).toBe('unread');
      req.flush({
        data: [rowFixture()],
        meta: { page: 1, limit: 15, total: 1, totalPages: 1, unreadCount: 1 },
      });
      detect();

      expect(inbox.filter()).toBe('unread');
    });

    it('tells the server every row is read and reports how many moved', () => {
      mount(2);
      openBell([rowFixture(), rowFixture({ id: 'n-2' })]);

      el.querySelector<HTMLButtonElement>('.popover-head .link-btn')!.click();
      httpMock.expectOne(`${LIST_URL}/read-all`).flush({ data: { updated: 2 } });
      detect();

      expect(toasts.success).toHaveBeenCalledWith('تم تحديد 2 إشعار كمقروء.');
      expect(el.querySelector('.badge-dot')).toBeNull();
      expect(el.querySelectorAll('.unread-tag').length).toBe(0);
    });

    it('surfaces a failed inbox load with a retry instead of an empty list', () => {
      mount();
      component().toggleBell();
      detect();

      httpMock.expectOne((r) => r.url === LIST_URL).flush(
        { error: { code: 'DB', message: 'انقطع الاتصال بقاعدة البيانات', statusCode: 503 } },
        { status: 503, statusText: 'Unavailable' },
      );
      detect();

      expect(el.querySelector('.popover-state--error')?.textContent).toContain(
        'انقطع الاتصال بقاعدة البيانات',
      );
      expect(el.querySelector('.inbox-item')).toBeNull();

      const load = vi.spyOn(inbox, 'loadInbox');
      el.querySelector<HTMLButtonElement>('.popover-state--error .link-btn')!.click();
      expect(load).toHaveBeenCalled();

      httpMock.expectOne((r) => r.url === LIST_URL).flush({
        data: [],
        meta: { page: 1, limit: 15, total: 0, totalPages: 1, unreadCount: 0 },
      });
    });
  });

  describe('low-stock scan', () => {
    it('posts the scan and reports what the server found', () => {
      mount();
      el.querySelector<HTMLButtonElement>('.btn-quick-action')!.click();

      const req = httpMock.expectOne(`${LIST_URL}/scan-low-stock`);
      expect(req.request.method).toBe('POST');
      req.flush({ data: { candidates: 6, dispatched: 6 } });
      answerCount(6);

      expect(toasts.info).toHaveBeenCalledWith('رُفعت 6 تنبيهة مخزون منخفض.');
    });

    it('says so when the scan finds nothing at threshold', () => {
      mount();
      el.querySelector<HTMLButtonElement>('.btn-quick-action')!.click();
      httpMock.expectOne(`${LIST_URL}/scan-low-stock`).flush({
        data: { candidates: 0, dispatched: 0 },
      });
      answerCount(0);

      expect(toasts.info).toHaveBeenCalledWith('لا أصناف عند أو تحت حدّهم الأدنى الآن.');
    });

    it('cannot be pressed twice while the scan is running', () => {
      mount();
      el.querySelector<HTMLButtonElement>('.btn-quick-action')!.click();
      detect();

      expect(el.querySelector<HTMLButtonElement>('.btn-quick-action')!.disabled).toBe(true);
      expect(el.querySelector('.btn-quick-action')?.textContent).toContain('جارٍ الفحص');

      httpMock
        .expectOne(`${LIST_URL}/scan-low-stock`)
        .flush({ data: { candidates: 1, dispatched: 1 } });
      answerCount(1);

      expect(el.querySelector<HTMLButtonElement>('.btn-quick-action')!.disabled).toBe(false);
    });

    it('reports a failed scan instead of pretending it ran', () => {
      mount();
      el.querySelector<HTMLButtonElement>('.btn-quick-action')!.click();
      httpMock.expectOne(`${LIST_URL}/scan-low-stock`).error(new ProgressEvent('error'));
      detect();

      expect(toasts.error).toHaveBeenCalledWith('تعذّر تنفيذ فحص المخزون المنخفض.');
      expect(el.querySelector<HTMLButtonElement>('.btn-quick-action')!.disabled).toBe(false);
    });
  });

  describe('global search', () => {
    it('sends one debounced request and lists the hits with their entity', () => {
      mount();
      const input = el.querySelector<HTMLInputElement>('.global-search-input')!;
      input.value = 'ORD-2026';
      input.dispatchEvent(new Event('input'));

      // Nothing during the pause, then exactly one request for the final term.
      expect(httpMock.match((r) => r.url === SEARCH_URL).length).toBe(0);
      vi.advanceTimersByTime(DEBOUNCE);

      const req = httpMock.expectOne((r) => r.url === SEARCH_URL);
      expect(req.request.params.get('q')).toBe('ORD-2026');
      req.flush({
        data: [
          hitFixture(),
          hitFixture({ id: 'c-1', type: 'CUSTOMER', title: 'سلمى', route: '/customers?q=s@lab.eg' }),
        ],
        meta: { query: 'ORD-2026', total: 2, perType: 5 },
      });
      detect();

      const hits = el.querySelectorAll('.hits-item button');
      expect(hits.length).toBe(2);
      expect(hits[0].textContent).toContain('طلب');
      expect(hits[0].textContent).toContain('ORD-2026-0042');
      expect(hits[1].textContent).toContain('عميل');
    });

    it('navigates to the route the server attached to the hit', () => {
      mount();
      const navigate = vi.spyOn(router, 'navigateByUrl');
      searchFor([hitFixture()], 'ORD-2026');

      el.querySelector<HTMLButtonElement>('.hits-item button')!.click();
      detect();

      expect(navigate).toHaveBeenCalledWith('/orders?q=ORD-2026-0042');
      expect(el.querySelector('.popover--hits')).toBeNull();
    });

    it('asks for two characters before querying, and distinguishes that from no results', () => {
      mount();
      const input = el.querySelector<HTMLInputElement>('.global-search-input')!;
      input.value = 'ا';
      input.dispatchEvent(new Event('input'));
      vi.advanceTimersByTime(DEBOUNCE);
      detect();

      expect(httpMock.match((r) => r.url === SEARCH_URL).length).toBe(0);
      expect(el.querySelector('.popover-state')?.textContent).toContain('حرفين');

      searchFor([], 'xyz');
      expect(el.querySelector('.popover-state')?.textContent).toContain('لا نتائج مطابقة');
    });

    it('keeps the server failure message instead of an empty-results lie', () => {
      mount();
      const input = el.querySelector<HTMLInputElement>('.global-search-input')!;
      input.value = 'vitamin';
      input.dispatchEvent(new Event('input'));
      vi.advanceTimersByTime(DEBOUNCE);

      httpMock.expectOne((r) => r.url === SEARCH_URL).flush(
        { error: { message: 'عدد كبير من الطلبات، حاول بعد قليل', statusCode: 429 } },
        { status: 429, statusText: 'Too Many Requests' },
      );
      detect();

      expect(el.querySelector('.popover-state--error')?.textContent).toContain(
        'عدد كبير من الطلبات، حاول بعد قليل',
      );
      expect(el.querySelector('.hits-item')).toBeNull();
    });

    it('moves the highlight with the arrows and opens with Enter', () => {
      mount();
      const navigate = vi.spyOn(router, 'navigateByUrl');
      searchFor([
        hitFixture({ id: 'p-1', type: 'PRODUCT', title: 'أ', subtitle: 'EXR-1', route: '/products?q=EXR-1' }),
        hitFixture({ id: 'p-2', type: 'PRODUCT', title: 'ب', subtitle: 'EXR-2', route: '/products?q=EXR-2' }),
      ]);

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
      detect();
      expect(el.querySelector('.hits-item.is-active')).not.toBeNull();

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
      detect();
      expect(component().activeHit()).toBe(1);

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
      detect();
      expect(navigate).toHaveBeenCalledWith('/products?q=EXR-2');
    });

    it('focuses the box on Ctrl+K, as the shortcut pill promises', () => {
      mount();
      const input = el.querySelector<HTMLInputElement>('.global-search-input')!;
      const focus = vi.spyOn(input, 'focus');

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }));
      detect();

      expect(focus).toHaveBeenCalled();
    });

    it('closes both panels on Escape', () => {
      mount();
      openBell([rowFixture()]);
      searchFor([hitFixture({ id: 'p-1', type: 'PRODUCT', route: '/products?q=EXR-1' })]);

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      detect();

      expect(el.querySelector('.popover--inbox')).toBeNull();
      expect(el.querySelector('.popover--hits')).toBeNull();
    });

    it('closes the panels when a press lands outside the header', () => {
      mount();
      openBell([rowFixture()]);

      document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
      detect();

      expect(el.querySelector('.popover--inbox')).toBeNull();
    });

    it('clears the box and the results together', () => {
      mount();
      searchFor([hitFixture({ id: 'p-1', type: 'PRODUCT', route: '/products?q=EXR-1' })]);

      el.querySelector<HTMLButtonElement>('.search-clear')!.click();
      detect();

      expect(el.querySelector<HTMLInputElement>('.global-search-input')!.value).toBe('');
      expect(el.querySelector('.popover--hits')).toBeNull();
    });
  });

  describe('sub-bar', () => {
    it('walks the URL the router actually landed on', async () => {
      // Real timers: this one awaits a genuine navigation, which the router
      // completes on the microtask queue.
      mount(1, false);
      expect(el.querySelector('.crumb.current')?.textContent).toContain('لوحة التحكم');

      await router.navigateByUrl('/products');
      detect();

      expect(el.querySelector('.crumb.current')?.textContent).toContain('المستحضرات والكتالوج');
      expect(el.querySelectorAll('.crumb').length).toBe(2);
    });

    it('keeps none of the old invented claims', () => {
      mount();
      const text = el.textContent ?? '';
      expect(text).not.toContain('سلسلة التبريد');
      expect(text).not.toContain('مزامنة فورية');
      expect(text).not.toContain('خوادم مشفرة');
      expect(el.querySelector('a[href="javascript:void(0)"]')).toBeNull();
    });

    it('dates the last answer instead of claiming realtime', () => {
      mount();
      const time = el.querySelector('.sync-time')?.textContent ?? '';
      expect(time).toContain('آخر فحص');
      // The count answer arrived at this very moment, so "now" is the truth.
      expect(time).toContain('الآن');
    });
  });
});
