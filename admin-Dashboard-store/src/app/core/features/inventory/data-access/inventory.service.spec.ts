import { TestBed } from '@angular/core/testing';
import { InventoryService } from './inventory.service';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';

import { LotStatusEnum } from '../../../models/enums/lot-status.enum';

/** Raw `/admin/inventory` fixtures used only to drive this unit test. This is
 * test input, not application mock data (the service itself ships no seed).
 * Shape mirrors the verified API contract: `stockState` is one of
 * SAFE | LOW | CRITICAL | DRAFT | OUT, and totalStock = availableStock + reservedStock. */
function rawFixture(): any[] {
  return [
    { id: 'p1', sku: 'ELX-A001', nameEn: 'Soothing Elixir', nameAr: 'سيروم مهدئ', status: 'LIVE', totalStock: 45, availableStock: 40, reservedStock: 5, lowStockThreshold: 10, basePriceCents: 5000, stockState: 'SAFE', category: { slug: 'serums', nameAr: 'سيرومات' }, lastMovement: { at: '2026-10-01T10:00:00.000Z', reasonCode: 'ADMIN_ADJUST_IN', quantityDelta: 10, stockAfter: 40 } },
    { id: 'p2', sku: 'ELX-B002', nameEn: 'Lab Antiseptic', nameAr: 'مطهر', status: 'LIVE', totalStock: 20, availableStock: 20, reservedStock: 0, lowStockThreshold: 25, basePriceCents: 3000, stockState: 'LOW', category: { slug: 'antiseptics', nameAr: 'مطهرات' }, lastMovement: null },
  ];
}

/** The paginated envelope the API actually returns. `total` is deliberately
 * larger than the page length: the pager must trust it, not the array. */
function envelope(total = 22): any {
  return { data: rawFixture(), meta: { page: 1, limit: 10, total, totalPages: 3 } };
}

describe('InventoryService', () => {
  let service: InventoryService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [InventoryService, provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(InventoryService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  /** Fetch and flush the inventory list so derived state has real rows. */
  function seed(): void {
    service.loadInventory().subscribe();
    httpMock.expectOne((r) => r.url.endsWith('/admin/inventory')).flush(envelope());
  }

  afterEach(() => {
    // The adjust flow intentionally leaves a POST + the two refetches pending; we
    // settle anything outstanding (looping because flushing the POST triggers them).
    let outstanding = httpMock.match(() => true);
    let guard = 0;
    while (outstanding.length > 0 && guard++ < 10) {
      outstanding.forEach((req) => req.flush(envelope()));
      outstanding = httpMock.match(() => true);
    }
  });

  it('starts with no products (zero-mock: nothing until the API responds)', () => {
    expect(service.rows().length).toBe(0);
    expect(service.totalItems()).toBe(0);
    expect(service.summary()).toBeNull();
  });

  it('sends page, limit, sortBy and order as query parameters', () => {
    service.setPageSize(5);
    service.setSort('availableStock');
    service.toggleOrder();
    // Every mutator reloads on its own, so the newest request is the one that
    // carries the combined query state. A stored total from an older response
    // must never win — see the stale-response test below.
    const requests = httpMock.match((r) => r.url.endsWith('/admin/inventory'));
    expect(requests.length).toBeGreaterThan(0);
    const req = requests[requests.length - 1];
    expect(req.request.params.get('page')).toBe('1');
    expect(req.request.params.get('limit')).toBe('5');
    expect(req.request.params.get('sortBy')).toBe('availableStock');
    expect(req.request.params.get('order')).toBe('desc');
    requests.forEach((r) => r.flush(envelope()));
  });

  it('reports meta.total, never the length of the loaded page (pager regression)', () => {
    seed();
    expect(service.rows().length).toBe(2);
    expect(service.totalItems()).toBe(22);
    expect(service.totalPages()).toBe(3);
  });

  it('maps the real backend stockState values onto lot status and label', () => {
    seed();
    const [safe, low] = service.rows();
    // Regression guard: the service used to compare against IN_STOCK/LOW_STOCK/
    // OUT_OF_STOCK, which the API never sends, so every row read 'نفد المخزون'.
    expect(safe.lotStatus).toBe(LotStatusEnum.Stable);
    expect(safe.statusLabel).toBe('متوفر');
    expect(low.lotStatus).toBe(LotStatusEnum.Low);
    expect(low.statusLabel).toBe('منخفض');
  });

  it('converts integer piastres to EGP and keeps available net of reserved', () => {
    seed();
    const [first] = service.rows();
    expect(first.priceEgp).toBe(50);
    expect(first.onHand).toBe(45);
    expect(first.reserved).toBe(5);
    expect(first.available).toBe(40);
  });

  it('debounces search into a q parameter on page 1 instead of filtering locally', () => {
    vi.useFakeTimers();
    try {
      service.setSearch('ELX');
      service.setSearch('ELX-A001');
      // Only one request after the pause, not one per keystroke.
      expect(httpMock.match((r) => r.url.endsWith('/admin/inventory')).length).toBe(0);
      vi.advanceTimersByTime(300);
      const req = httpMock.expectOne((r) => r.url.endsWith('/admin/inventory'));
      expect(req.request.params.get('q')).toBe('ELX-A001');
      expect(req.request.params.get('page')).toBe('1');
      req.flush(envelope());
      expect(service.rows().length).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('category and state filters become query parameters', () => {
    service.setCategory('serums');
    let req = httpMock.expectOne((r) => r.url.endsWith('/admin/inventory'));
    expect(req.request.params.get('category')).toBe('serums');
    expect(req.request.params.get('state')).toBeNull();
    req.flush(envelope());

    service.setState('LOW');
    req = httpMock.expectOne((r) => r.url.endsWith('/admin/inventory'));
    expect(req.request.params.get('state')).toBe('LOW');
    // Lowest-first is what makes the "low stock" view useful.
    expect(req.request.params.get('order')).toBe('asc');
    req.flush(envelope());
  });

  it('does not send q when the search box is empty', () => {
    service.setCategory('all');
    const req = httpMock.expectOne((r) => r.url.endsWith('/admin/inventory'));
    expect(req.request.params.has('q')).toBe(false);
    req.flush(envelope());
  });

  it('resetFilters returns to the server default view', () => {
    service.setCategory('serums');
    httpMock.expectOne((r) => r.url.endsWith('/admin/inventory')).flush(envelope());
    service.setState('OUT');
    httpMock.expectOne((r) => r.url.endsWith('/admin/inventory')).flush(envelope());
    service.toggleOrder();
    httpMock.expectOne((r) => r.url.endsWith('/admin/inventory')).flush(envelope());
    expect(service.order()).toBe('desc');

    service.resetFilters();
    const req = httpMock.expectOne((r) => r.url.endsWith('/admin/inventory'));
    expect(service.filters()).toEqual({ search: '', category: 'all', state: 'all' });
    expect(req.request.params.get('category')).toBeNull();
    expect(req.request.params.get('state')).toBeNull();
    expect(req.request.params.get('sortBy')).toBe('availableStock');
    expect(req.request.params.get('order')).toBe('asc');
    expect(req.request.params.get('page')).toBe('1');
    req.flush(envelope());
  });

  it('setPage clamps to the server page count', () => {
    seed();
    service.setPage(99);
    expect(service.page()).toBe(3);
    const req = httpMock.expectOne((r) => r.url.endsWith('/admin/inventory'));
    expect(req.request.params.get('page')).toBe('3');
    req.flush(envelope());
  });

  it('drops a stale response instead of painting it over a newer view', () => {
    service.loadInventory().subscribe();
    const first = httpMock.expectOne((r) => r.url.endsWith('/admin/inventory'));
    service.setCategory('serums');
    const second = httpMock.expectOne((r) => r.url.endsWith('/admin/inventory'));
    second.flush({ data: [{ id: 'p2', sku: 'ELX-B002', nameEn: 'B', status: 'LIVE', totalStock: 1, availableStock: 1, reservedStock: 0, lowStockThreshold: 0, basePriceCents: 100, stockState: 'SAFE' }], meta: { total: 1 } });
    first.flush(envelope(50));
    expect(service.rows().map((r) => r.id)).toEqual(['p2']);
    expect(service.totalItems()).toBe(1);
  });

  it('toggles select all and prunes ids that left the page', () => {
    seed();
    service.toggleSelectAll();
    expect(service.isAllSelected()).toBe(true);
    service.toggleSelectAll();
    expect(service.selectedIds().size).toBe(0);

    service.toggleSelectItem('p1');
    service.toggleSelectItem('p999-not-on-this-page');
    service.loadInventory().subscribe();
    httpMock
      .expectOne((r) => r.url.endsWith('/admin/inventory'))
      .flush({ data: [rawFixture()[1]], meta: { total: 22 } });
    expect([...service.selectedIds()]).toEqual([]);
  });

  it('posts a signed delta for a movement and refetches list and summary', () => {
    seed();
    let result: any;
    service
      .adjustStock({ itemId: 'p1', kind: 'issue', quantity: 4, reason: 'صرف' })
      .subscribe((r) => (result = r));

    const post = httpMock.expectOne((r) => r.url.endsWith('/admin/inventory/adjust'));
    expect(post.request.body).toEqual({ productId: 'p1', delta: -4, note: 'صرف' });
    post.flush({ data: { id: 'm1' } });
    expect(result).toEqual({ ok: true });

    // The rows on screen must be re-read, not edited in place.
    httpMock.expectOne((r) => r.url.endsWith('/admin/inventory')).flush(envelope());
    httpMock.expectOne((r) => r.url.endsWith('/admin/inventory/summary')).flush({ data: {} });
  });

  it('surfaces a rejected movement as an error instead of pretending it worked', () => {
    seed();
    let result: any;
    service
      .adjustStock({ itemId: 'p1', kind: 'issue', quantity: 999, reason: 'صرف' })
      .subscribe((r) => (result = r));

    const post = httpMock.expectOne((r) => r.url.endsWith('/admin/inventory/adjust'));
    post.flush({ error: { code: 'INSUFFICIENT_STOCK', message: 'الرصيد غير كافٍ' } }, { status: 400, statusText: 'Bad Request' });
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('الرصيد غير كافٍ');
    expect(service.error()).toBe('الرصيد غير كافٍ');
    // A rejected movement changes nothing server-side, so the page must not
    // refetch (the refresh sits after a successful POST) and the rows on screen
    // stay exactly as they were.
    expect(httpMock.match((r) => r.url.endsWith('/admin/inventory')).length).toBe(0);
    expect(service.rows().length).toBe(2);
  });

  it('shows an error state on HTTP failure with no local substitute', () => {
    service.loadInventory().subscribe();
    const req = httpMock.expectOne((r) => r.url.endsWith('/admin/inventory'));
    req.error(new ProgressEvent('error'));
    expect(service.rows().length).toBe(0);
    expect(service.totalItems()).toBe(0);
    expect(service.error()).toContain('تعذّر الوصول إلى خدمة المخزون');
  });

  it('loads summary, ledger and categories from their own endpoints', () => {
    service.loadSummary().subscribe();
    httpMock
      .expectOne((r) => r.url.endsWith('/admin/inventory/summary'))
      .flush({ data: { totalSkus: 19, outOfStock: 4, lowStock: 4, reservedUnits: 48, totalUnits: 720, availableUnits: 672, stockValueCents: 20636500 } });
    expect(service.summary()?.totalSkus).toBe(19);

    service.loadLedger(5).subscribe();
    const ledgerReq = httpMock.expectOne((r) => r.url.endsWith('/admin/inventory/movements'));
    expect(ledgerReq.request.params.get('limit')).toBe('5');
    ledgerReq.flush({ data: [{ id: 'm1', productId: 'p1', type: 'ADJUST', quantityDelta: 10, stockAfter: 40, reasonCode: 'ADMIN_ADJUST_IN', at: '2026-10-01T10:00:00.000Z', product: { id: 'p1', sku: 'ELX-A001', nameAr: 'سيروم مهدئ' } }] });
    expect(service.ledger().length).toBe(1);
    expect(service.ledgerLoading()).toBe(false);

    service.loadCategories().subscribe();
    httpMock
      .expectOne((r) => r.url.endsWith('/admin/categories'))
      .flush({ data: [{ slug: 'serums', nameAr: 'سيرومات' }, { slug: '', nameAr: 'بلا رمز' }] });
    // A category with no slug cannot be filtered on, so it is dropped.
    expect(service.categories()).toEqual([{ slug: 'serums', nameAr: 'سيرومات' }]);
  });

  it('exports only the rows the server put on screen', () => {
    seed();
    const csv = service.exportCsv();
    expect(csv.split('\n')).toHaveLength(3); // header + 2 rows
    expect(csv).toContain('ELX-A001');
    expect(csv).toContain('stockState');
  });
});
