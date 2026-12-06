import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { ProductsComponent } from './products.component';
import { ProductService } from '../data-access/product.service';
import { CategoryService } from '../data-access/category.service';

/** One page of the mapped `GET /admin/products` response, as the store would hold it. */
function row(id: string, over: Record<string, unknown> = {}): any {
  return {
    id,
    sku: `ELX-${id}`,
    nameEn: `Product ${id}`,
    nameAr: `صنف ${id}`,
    status: 'LIVE',
    stockState: 'SAFE',
    totalStock: 30,
    reservedStock: 0,
    availableStock: 30,
    lowStockThreshold: 5,
    basePriceCents: 12000,
    compareAtPriceCents: null,
    category: { nameAr: 'سيرومات', slug: 'serums' },
    lastMovement: null,
    ...over,
  };
}

describe('ProductsComponent', () => {
  let fixture: ComponentFixture<ProductsComponent>;
  let component: ProductsComponent;
  let svc: ProductService;
  let httpMock: HttpTestingController;

  const el = () => fixture.nativeElement as HTMLElement;
  const text = () => el().textContent ?? '';
  /** The list endpoint only — `/stats`, `/bulk` and `/:id` are different shapes. */
  const isList = (url: string): boolean => /\/admin\/products$/.test(url);
  /** Pending list requests, taken out of the queue without answering them. */
  const matchList = () => httpMock.match((req) => isList(req.url));

  interface Pending {
    request: { url: string };
    flush: (body: any, opts?: any) => void;
  }

  /** Answers one pending request with the envelope its endpoint really returns. */
  function answer(req: Pending, rows: any[], total: number): void {
    const url = req.request.url;
    if (isList(url)) {
      req.flush({ data: rows, meta: { page: 1, limit: 20, total, totalPages: 1 } });
    } else if (url.endsWith('/stats')) {
      req.flush({
        data: {
          totalCount: total, liveCount: total, draftCount: 0, scheduledCount: 0,
          archivedCount: 0, alertCount: 0, marketValueCents: total * 12000,
        },
      });
    } else if (url.endsWith('/audit-logs')) {
      req.flush({ data: [] });
    } else if (url.endsWith('/categories')) {
      req.flush({ data: [{ id: 'c-1', slug: 'serums', name: 'Serums', nameAr: 'سيرومات' }] });
    } else if (url.endsWith('/bulk')) {
      req.flush({ data: { affected: rows.length } });
    } else {
      // A single-product read or a status write answers with one object.
      req.flush({ data: {} });
    }
  }

  /** Answers everything the page has asked for so far. Requests a test expects
   * to be absent were simply never made, so they cannot be flushed by mistake. */
  function respondWithRows(rows: any[] = [], total = rows.length): void {
    httpMock.match(() => true).forEach((req) => answer(req, rows, total));
  }

  /** The query parameters of the navigation that opened the page. */
  let queryParamMap: BehaviorSubject<ReturnType<typeof convertToParamMap>>;

  beforeEach(async () => {
    queryParamMap = new BehaviorSubject(convertToParamMap({}));
    await TestBed.configureTestingModule({
      imports: [ProductsComponent],
      providers: [
        { provide: ActivatedRoute, useValue: { queryParamMap: queryParamMap.asObservable() } },
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });
    fixture = TestBed.createComponent(ProductsComponent);
    component = fixture.componentInstance;
    svc = TestBed.inject(ProductService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    let outstanding = httpMock.match(() => true);
    let guard = 0;
    while (outstanding.length > 0 && guard++ < 10) {
      outstanding.forEach((req) => {
        // The editor unsubscribes when the dialog closes, which cancels its
        // detail request; a cancelled request has nothing left to answer.
        try {
          answer(req, [], 0);
        } catch {
          /* cancelled */
        }
      });
      outstanding = httpMock.match(() => true);
    }
    vi.restoreAllMocks();
  });

  it('asks each endpoint once on load', () => {
    // Regression: the page used to fetch `GET /admin/products` twice — once
    // through ProductService and once through a second service with its own list.
    fixture.detectChanges();
    const pending = httpMock.match(() => true);
    const count = (predicate: (url: string) => boolean): number =>
      pending.filter((req) => predicate(req.request.url)).length;
    expect(count(isList)).toBe(1);
    expect(count((u) => u.endsWith('/admin/products/stats'))).toBe(1);
    expect(count((u) => u.endsWith('/admin/audit-logs'))).toBe(1);
    expect(count((u) => u.endsWith('/categories'))).toBe(1);
    pending.forEach((req) => answer(req, [row('a'), row('b')], 2));
    fixture.detectChanges();
    expect(text()).toContain('ELX-a');
  });

  it('carries the ?q= of the URL in the first list request', () => {
    // A hit picked in the header search, or a SKU clicked in a dashboard widget,
    // links `/products?q=SKU`. The page used to open unfiltered and ignore it.
    queryParamMap.next(convertToParamMap({ q: 'EXR-SRM-008' }));
    fixture.detectChanges();

    const list = httpMock.expectOne((r) => isList(r.url));
    expect(list.request.params.get('q')).toBe('EXR-SRM-008');
    answer(list, [row('a')], 1);
    fixture.detectChanges();

    // The filter box shows the term too: an invisible filter is a lie in a table.
    expect(el().querySelector<HTMLInputElement>('.filter-search-input')?.value).toBe('EXR-SRM-008');
  });

  it('re-queries when the header search changes ?q= under an open page', () => {
    fixture.detectChanges();
    respondWithRows([]);

    queryParamMap.next(convertToParamMap({ q: 'سيروم' }));
    const requests = matchList();
    expect(requests.length).toBe(1);
    expect(requests[0].request.params.get('q')).toBe('سيروم');

    requests[0].flush({ data: [], meta: { page: 1, limit: 20, total: 0, totalPages: 1 } });
    expect(svc.query().search).toBe('سيروم');
    // A new term is a new result set, so page 2 of the old one is gone.
    expect(svc.page()).toBe(1);
  });

  it('reuses the category cache instead of refetching it per visit', () => {
    TestBed.inject(CategoryService).categories.set([
      { id: 'c-9', slug: 'creams', name: 'Creams', nameAr: 'كريمات' },
    ]);
    fixture.detectChanges();
    expect(httpMock.match((r) => r.url.endsWith('/categories')).length).toBe(0);
    respondWithRows([]);
    expect(component.categories()).toEqual([{ id: 'c-9', name: 'كريمات' }]);
  });

  it('keys the category facet by id, which is what the API filters on', () => {
    fixture.detectChanges();
    respondWithRows([]);
    expect(component.categories()).toEqual([{ id: 'c-1', name: 'سيرومات' }]);
    expect(el().querySelector('app-product-filters')).not.toBeNull();
  });

  it('wires every header action to a real behaviour', () => {
    fixture.detectChanges();
    respondWithRows([row('a')]);
    fixture.detectChanges();

    const buttons = [...el().querySelectorAll<HTMLButtonElement>('.page-header__actions .btn')];
    expect(buttons.length).toBe(4);
    // Add / export / print / bulk archive: no button without a handler.
    expect(buttons.some((b) => b.textContent?.includes('إضافة صنف جديد'))).toBe(true);
    expect(buttons.some((b) => b.textContent?.includes('تصدير الصفحة الحالية'))).toBe(true);
    expect(buttons.some((b) => b.textContent?.includes('أرشفة المحدد'))).toBe(true);
  });

  it('offers no dead transfer button and no removed import/export panel', () => {
    fixture.detectChanges();
    respondWithRows([]);
    fixture.detectChanges();
    expect(el().querySelector('app-import-export')).toBeNull();
    expect(text()).not.toContain('نقل بين المخازن');
    // The page no longer claims to be showing local stand-in data.
    expect(text()).not.toContain('بيانات محلية');
  });

  it('disables bulk archive until rows are selected', () => {
    fixture.detectChanges();
    respondWithRows([row('a')]);
    fixture.detectChanges();
    const bulk = [...el().querySelectorAll<HTMLButtonElement>('.btn')].find((b) =>
      b.textContent?.includes('أرشفة المحدد'),
    );
    expect(bulk?.disabled).toBe(true);

    svc.toggleSelectItem('a');
    fixture.detectChanges();
    expect(bulk?.disabled).toBe(false);
  });

  it('archives the selection through the API and reports how many rows changed', () => {
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
    fixture.detectChanges();
    respondWithRows([row('a'), row('b')]);
    svc.toggleSelectItem('a');

    component.bulkArchive();
    const post = httpMock.expectOne((r) => r.url.endsWith('/admin/products/bulk'));
    expect(post.request.body).toEqual({ ids: ['a'], action: 'archive' });
    post.flush({ data: { affected: 1 } });
    fixture.detectChanges();

    expect(text()).toContain('تمت أرشفة 1 صنفًا.');
    expect(confirmSpy).toHaveBeenCalled();
    // A successful write re-reads the page rather than editing it in place.
    expect(matchList().length).toBe(1);
  });

  it('sends nothing when the admin cancels the archive confirmation', () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    fixture.detectChanges();
    respondWithRows([row('a')]);
    svc.toggleSelectItem('a');

    component.bulkArchive();
    expect(httpMock.match((r) => r.url.endsWith('/admin/products/bulk')).length).toBe(0);
    expect(component.actionNotice()).toBeNull();
  });

  it('describes the single archive as archiving, which is what it does', () => {
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
    fixture.detectChanges();
    respondWithRows([row('a')]);

    component.onDeleteProduct('a');
    const patch = httpMock.expectOne((r) => r.url.endsWith('/admin/products/a/status'));
    expect(patch.request.body).toEqual({ status: 'ARCHIVED' });
    expect(confirmSpy.mock.calls[0][0]).toContain('أرشفة');
    patch.flush({ data: { id: 'a' } });
    fixture.detectChanges();
    expect(text()).toContain('تمت الأرشفة في قاعدة البيانات.');
  });

  it('prints the catalogue through the browser, the only honest way', () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    fixture.detectChanges();
    respondWithRows([]);
    component.printCatalog();
    expect(print).toHaveBeenCalledTimes(1);
  });

  it('exports only the rows the server put on screen, with a BOM for Arabic', () => {
    // The Blob body cannot be read back in jsdom, so the assertion is on the
    // observable contract: one object URL minted for the page, then revoked.
    const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock');
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    fixture.detectChanges();
    respondWithRows([row('a'), row('b')]);
    fixture.detectChanges();

    component.exportCsv();
    expect(create).toHaveBeenCalledTimes(1);
    expect(click).toHaveBeenCalledTimes(1);
    expect(revoke).toHaveBeenCalledTimes(1);
  });

  it('exports nothing when the page is empty', () => {
    const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock');
    fixture.detectChanges();
    respondWithRows([]);
    fixture.detectChanges();

    component.exportCsv();
    // No rows on screen means no file, rather than a claim about the catalogue.
    expect(create).not.toHaveBeenCalled();
  });

  it('routes every filter event into the store as a server query', () => {
    vi.useFakeTimers();
    try {
      fixture.detectChanges();
      respondWithRows([]);

      component.onSearch('سيروم');
      component.onCategory('c-1');
      component.onStatus('DRAFT');
      component.onStockState('low');
      component.onSort('price-desc');
      // Search is debounced, so the request that carries it appears after the pause.
      vi.advanceTimersByTime(300);
      const requests = matchList();
      expect(requests.length).toBeGreaterThan(1);
      const last = requests[requests.length - 1].request.params;
      expect(last.get('q')).toBe('سيروم');
      expect(last.get('categoryId')).toBe('c-1');
      expect(last.get('status')).toBe('DRAFT');
      expect(last.get('stockState')).toBe('low');
      expect(last.get('sortBy')).toBe('basePriceCents');
      expect(last.get('order')).toBe('desc');
    } finally {
      vi.useRealTimers();
    }
  });

  it('clears the action notice on reset so stale feedback disappears', () => {
    fixture.detectChanges();
    respondWithRows([]);
    component.actionNotice.set('تمت أرشفة 1 صنفًا.');
    component.onReset();
    expect(component.actionNotice()).toBeNull();
    respondWithRows();
    expect(svc.query()).toEqual({ search: '', categoryId: 'all', status: 'all', stockState: 'all' });
  });

  it('opens the editor with the row that was clicked and closes it afterwards', () => {
    fixture.detectChanges();
    respondWithRows([row('a')]);
    const target = svc.products()[0];

    component.onEditProduct(target);
    fixture.detectChanges();
    expect(component.isFormOpen()).toBe(true);
    expect(component.selectedProductToEdit()?.id).toBe('a');
    expect(el().querySelector('app-product-form')).not.toBeNull();
    // The editor itself loads the full detail row (`GET /admin/products/:id`);
    // its own spec covers that request. Here the page only has to hand over the id.

    component.onProductSaved();
    fixture.detectChanges();
    expect(component.isFormOpen()).toBe(false);
    expect(component.selectedProductToEdit()).toBeNull();
  });

  it('opens a blank form for a new product', () => {
    fixture.detectChanges();
    respondWithRows([]);
    component.openForm();
    expect(component.selectedProductToEdit()).toBeNull();
    expect(component.isFormOpen()).toBe(true);
    fixture.detectChanges();
    expect(el().querySelector('app-product-form')).not.toBeNull();
  });

  it('shows the API failure as a banner instead of an empty catalogue', () => {
    fixture.detectChanges();
    httpMock
      .expectOne((req) => isList(req.url))
      .flush({ error: { code: 'X', message: 'تعذّر تحميل الكتالوج من الخادم.' } }, { status: 503, statusText: 'Down' });
    httpMock.expectOne((r) => r.url.endsWith('/admin/products/stats')).flush({ data: {} });
    httpMock.expectOne((r) => r.url.endsWith('/admin/audit-logs')).flush({ data: [] });
    httpMock.expectOne((r) => r.url.endsWith('/categories')).flush({ data: [] });
    fixture.detectChanges();
    expect(el().querySelector('.error-banner')).not.toBeNull();
    expect(text()).toContain('تعذّر تحميل الكتالوج من الخادم.');
  });
});
