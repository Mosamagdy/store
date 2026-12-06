import { TestBed } from '@angular/core/testing';
import { ProductService, PRODUCT_SORT_OPTIONS } from './product.service';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';

import { LotStatusEnum } from '../../../models/enums/lot-status.enum';

/** Raw `/admin/products` fixtures for this unit test only (test input, not app
 * mock data — the service ships no seed and starts empty). Shape mirrors the
 * verified API contract: prices in integer piastres, `stockState` derived
 * server-side, `lastMovement` the newest `StockMovement` row or null. */
function rawFixture(): any[] {
  return [
    {
      id: 'a1', sku: 'ELX-SER-003', slug: 'soothing-serum', nameAr: 'سيروم مهدئ', nameEn: 'Soothing Serum',
      category: { nameAr: 'العناية بالبشرة', slug: 'skincare' }, status: 'LIVE', stockState: 'LOW',
      basePriceCents: 5000, compareAtPriceCents: 8000, totalStock: 12, reservedStock: 2, availableStock: 10,
      lowStockThreshold: 10,
      lastMovement: { at: '2026-10-05T08:00:00.000Z', reasonCode: 'ORDER_DISPATCH', quantityDelta: -2, stockAfter: 10 },
    },
    {
      id: 'a2', sku: 'ELX-CRM-004', slug: 'hydra-cream', nameAr: 'كريم مرطب', nameEn: 'Hydra Cream',
      category: { nameAr: 'العناية بالبشرة', slug: 'skincare' }, status: 'ARCHIVED', stockState: 'DRAFT',
      basePriceCents: 3000, compareAtPriceCents: null, totalStock: 20, reservedStock: 0, availableStock: 20,
      lowStockThreshold: 5, lastMovement: null,
    },
  ];
}

/** `meta.total` is deliberately larger than the page length: the pager must
 * trust the API count, which is the exact bug this rewrite fixed. */
function envelope(total = 47): any {
  return { data: rawFixture(), meta: { page: 1, limit: 20, total, totalPages: 3 } };
}

describe('ProductService', () => {
  let svc: ProductService;
  let httpMock: HttpTestingController;

  const listUrl = (r: { url: string }): boolean => r.url.endsWith('/admin/products');

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    svc = TestBed.inject(ProductService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    // Mutations cascade into list + stats + audit refetches; settle whatever is
    // still pending so each test does not have to flush the whole tree itself.
    let outstanding = httpMock.match(() => true);
    let guard = 0;
    while (outstanding.length > 0 && guard++ < 10) {
      outstanding.forEach((req) => {
        if (req.request.url.endsWith('/stats')) req.flush({ data: {} });
        else if (req.request.url.endsWith('/audit-logs')) req.flush({ data: [] });
        else req.flush(envelope());
      });
      outstanding = httpMock.match(() => true);
    }
  });

  /** Trigger loadProducts and flush the admin catalog response. */
  function seed(): void {
    svc.loadProducts().subscribe();
    httpMock.expectOne(listUrl).flush(envelope());
  }

  it('starts empty until the API returns (zero-mock: no seed)', () => {
    expect(svc.products().length).toBe(0);
    expect(svc.totalItems()).toBe(0);
    // KPIs have no local substitute either: they stay null until /stats answers.
    expect(svc.stats()).toBeNull();
    expect(svc.auditTrail()).toEqual([]);
  });

  it('reports meta.total, never the length of the fetched page (pager regression)', () => {
    seed();
    expect(svc.products().length).toBe(2);
    expect(svc.totalItems()).toBe(47);
    expect(svc.totalPages()).toBe(3);
  });

  it('pages with the configured limit instead of pulling the whole catalogue', () => {
    // Regression: the old store asked for `?limit=100` and sliced in the browser.
    svc.loadProducts().subscribe();
    const req = httpMock.expectOne(listUrl);
    expect(req.request.params.get('limit')).toBe('20');
    req.flush(envelope());
  });

  it('maps piastres to EGP and derives the discount from the two price columns', () => {
    seed();
    const [first] = svc.products();
    expect(first.priceEgp).toBe(50);
    expect(first.originalPriceEgp).toBe(80);
    expect(first.discountPercent).toBe(38); // round((8000-5000)/8000*100)
    expect(first.onHand).toBe(12);
    expect(first.reserved).toBe(2);
    expect(first.available).toBe(10);
    expect(first.safetyStock).toBe(10);
  });

  it('omits discount fields when the API sends no compare-at price', () => {
    seed();
    const [, archived] = svc.products();
    expect(archived.originalPriceEgp).toBeUndefined();
    expect(archived.discountPercent).toBeUndefined();
  });

  it('keeps archived and scheduled SKUs distinct from drafts', () => {
    seed();
    const [live, archived] = svc.products();
    expect(live.publishStatus).toBe('live');
    // Regression: everything not LIVE used to be rendered as a draft, which made
    // the table offer "publish" on an archived SKU and hid the real state.
    expect(archived.publishStatus).toBe('archived');
    expect(archived.statusLabel).toBe('مؤرشف');
    expect(archived.lotStatus).toBe(LotStatusEnum.Draft);
  });

  it('translates the server stockState into the pill the table renders', () => {
    seed();
    const [low] = svc.products();
    expect(low.stockState).toBe('LOW');
    expect(low.lotStatus).toBe(LotStatusEnum.Low);
    expect(low.statusLabel).toBe('منخفض');
  });

  it('turns the sort preset into the column and direction the API whitelists', () => {
    svc.setSort('price-asc');
    const req = httpMock.expectOne(listUrl);
    expect(req.request.params.get('sortBy')).toBe('basePriceCents');
    expect(req.request.params.get('order')).toBe('asc');
    req.flush(envelope());
  });

  it('ignores a sort key the backend cannot resolve', () => {
    // An unsupported column would be rejected (or silently ignored) server-side,
    // so the store refuses to send it at all.
    const before = svc.sortKey();
    svc.setSort('not-a-column');
    expect(svc.sortKey()).toBe(before);
    expect(httpMock.match(listUrl).length).toBe(0);
  });

  it('every sort preset maps to a sortBy the admin products DTO accepts', () => {
    const allowed = ['createdAt', 'nameEn', 'basePriceCents', 'soldCount', 'availableStock'];
    for (const option of PRODUCT_SORT_OPTIONS) {
      expect(allowed).toContain(option.column);
      expect(option.label.length).toBeGreaterThan(0);
    }
  });

  it('search, category, status and stock state become query parameters', () => {
    svc.setCategory('c-1');
    svc.setStatus('LIVE');
    svc.setStockState('low');
    // Each mutator reloads on its own, so the newest request carries the
    // combined state and the superseded ones are simply dropped by the store.
    const requests = httpMock.match(listUrl);
    const req = requests[requests.length - 1];
    expect(req.request.params.get('categoryId')).toBe('c-1');
    expect(req.request.params.get('status')).toBe('LIVE');
    expect(req.request.params.get('stockState')).toBe('low');
    expect(req.request.params.has('q')).toBe(false);
    requests.forEach((r) => r.flush(envelope()));
  });

  it('debounces search into one q request on page 1', () => {
    vi.useFakeTimers();
    try {
      svc.setSearch('ELX');
      svc.setSearch('ELX-SER-003');
      expect(httpMock.match(listUrl).length).toBe(0);
      vi.advanceTimersByTime(300);
      const req = httpMock.expectOne(listUrl);
      expect(req.request.params.get('q')).toBe('ELX-SER-003');
      expect(req.request.params.get('page')).toBe('1');
      req.flush(envelope());
    } finally {
      vi.useRealTimers();
    }
  });

  it('resetFilters returns to the server default view', () => {
    svc.setCategory('c-1');
    httpMock.expectOne(listUrl).flush(envelope());
    svc.setPage(2);
    httpMock.expectOne(listUrl).flush(envelope());

    svc.resetFilters();
    const req = httpMock.expectOne(listUrl);
    expect(svc.query()).toEqual({ search: '', categoryId: 'all', status: 'all', stockState: 'all' });
    expect(svc.sortKey()).toBe('newest');
    expect(req.request.params.get('page')).toBe('1');
    expect(req.request.params.has('categoryId')).toBe(false);
    req.flush(envelope());
  });

  it('clamps a page request to the server page count', () => {
    seed();
    svc.setPage(99);
    expect(svc.page()).toBe(3);
    httpMock.expectOne(listUrl).flush(envelope());
  });

  it('drops a stale list response instead of painting it over a newer one', () => {
    svc.loadProducts().subscribe();
    const first = httpMock.expectOne(listUrl);
    svc.setCategory('c-1');
    const second = httpMock.expectOne(listUrl);
    second.flush({ data: [rawFixture()[0]], meta: { total: 1 } });
    first.flush(envelope(500));
    expect(svc.products().map((p) => p.id)).toEqual(['a1']);
    expect(svc.totalItems()).toBe(1);
  });

  it('loads catalogue KPIs from /admin/products/stats', () => {
    svc.loadStats().subscribe();
    httpMock
      .expectOne((r) => r.url.endsWith('/admin/products/stats'))
      .flush({
        data: {
          totalCount: 22, liveCount: 18, draftCount: 2, scheduledCount: 1, archivedCount: 1,
          alertCount: 5, marketValueCents: 20636500,
        },
      });
    expect(svc.stats()?.totalCount).toBe(22);
    // Integer piastres stay intact in the store; only the view divides.
    expect(svc.stats()?.marketValueCents).toBe(20636500);
  });

  it('a failed stats call leaves the cards empty rather than showing invented numbers', () => {
    svc.loadStats().subscribe();
    httpMock.expectOne((r) => r.url.endsWith('/admin/products/stats')).error(new ProgressEvent('error'));
    expect(svc.stats()).toBeNull();
  });

  it('reads the change history from the real AuditLog table', () => {
    svc.loadAuditTrail(6).subscribe();
    const req = httpMock.expectOne((r) => r.url.endsWith('/admin/audit-logs'));
    expect(req.request.params.get('entity')).toBe('Product');
    expect(req.request.params.get('limit')).toBe('6');
    req.flush({
      data: [
        { id: 'x1', at: '2026-10-30T10:00:00.000Z', entity: 'Product', entityId: 'a1', action: 'UPDATE', actorType: 'USER', actor: 'Sarah', changedFields: ['basePriceCents'] },
      ],
    });
    expect(svc.auditTrail().length).toBe(1);
    expect(svc.auditLoading()).toBe(false);
  });

  it('a sidebar refresh does not cancel the table request in flight', () => {
    // Regression: both endpoints shared one stale-response counter, so loading
    // the audit trail invalidated the list request and the table went blank.
    svc.loadProducts().subscribe();
    const list = httpMock.expectOne(listUrl);
    svc.loadAuditTrail().subscribe();
    httpMock.expectOne((r) => r.url.endsWith('/admin/audit-logs')).flush({ data: [] });
    list.flush(envelope());
    expect(svc.products().length).toBe(2);
  });

  it('prunes selected ids that left the page', () => {
    seed();
    svc.toggleSelectAll();
    expect(svc.isAllSelected()).toBe(true);
    svc.toggleSelectItem('a1');
    expect(svc.selectedIds().size).toBe(1);
    svc.clearSelection();
    expect(svc.selectedIds().size).toBe(0);

    svc.toggleSelectItem('a1');
    svc.toggleSelectItem('gone-from-this-page');
    svc.loadProducts().subscribe();
    httpMock.expectOne(listUrl).flush({ data: [rawFixture()[1]], meta: { total: 47 } });
    expect([...svc.selectedIds()]).toEqual([]);
  });

  it('archiving a SKU is a status write followed by a server re-read', () => {
    svc.deleteProduct('a1').subscribe();
    const patch = httpMock.expectOne((r) => r.url.endsWith('/admin/products/a1/status'));
    expect(patch.request.body).toEqual({ status: 'ARCHIVED' });
    patch.flush({ data: { id: 'a1', status: 'ARCHIVED' } });
    // Nothing is edited locally: the row comes back from the API.
    expect(httpMock.match(listUrl).length).toBe(1);
    expect(httpMock.match((r) => r.url.endsWith('/admin/products/stats')).length).toBe(1);
    expect(httpMock.match((r) => r.url.endsWith('/admin/audit-logs')).length).toBe(1);
  });

  it('bulk archive posts the selection and reports how many rows changed', () => {
    let result: any;
    svc.bulkArchive(['a1', 'a2']).subscribe((r) => (result = r));
    const post = httpMock.expectOne((r) => r.url.endsWith('/admin/products/bulk'));
    expect(post.request.body).toEqual({ ids: ['a1', 'a2'], action: 'archive' });
    post.flush({ data: { affected: 2 } });
    expect(result).toEqual({ affected: 2 });
    expect(svc.selectedIds().size).toBe(0);
  });

  it('records an error state on HTTP failure with no local substitute', () => {
    let done = false;
    svc.loadProducts().subscribe(() => (done = true));
    const req = httpMock.expectOne(listUrl);
    req.error(new ProgressEvent('error'), { statusText: 'Unavailable' });
    expect(done).toBe(true);
    expect(svc.products().length).toBe(0);
    expect(svc.totalItems()).toBe(0);
    expect(svc.error()).toContain('تعذّر تحميل الكتالوج من الخادم');
    expect(svc.loading()).toBe(false);
  });

  it('prefers the backend message over the generic one', () => {
    svc.loadProducts().subscribe();
    httpMock
      .expectOne(listUrl)
      .flush({ error: { code: 'VALIDATION', message: 'صفحة غير صالحة' } }, { status: 400, statusText: 'Bad Request' });
    expect(svc.error()).toBe('صفحة غير صالحة');
  });
});
