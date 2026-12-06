import { Injectable, computed, inject, signal } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, catchError, of, tap, map } from 'rxjs';
import {
  ApiStockState,
  CatalogFilterQuery,
  CatalogStats,
  ProductInterface,
  ProductSortColumn,
  PublishStatus,
} from '../../../models/interfaces/product.interface';
import { AuditLogEntry } from '../../../models/interfaces/audit-log.interface';
import { environment } from '../../../../../environments/environment';
import { queryParams } from '../../../shared/utils/query-params';
import {
  normalizeSearch,
  catalogStatusLabel,
  stockStateToLotStatus,
} from '../../../services/catalog.rules';

/** Milliseconds of typing to absorb before hitting the API. */
const SEARCH_DEBOUNCE_MS = 300;

/** A sort preset: the label the admin sees, the pair the API understands. */
export interface CatalogSortOption {
  key: string;
  label: string;
  column: ProductSortColumn;
  direction: 'asc' | 'desc';
}

/**
 * Kept in the data-access layer on purpose: these are the columns the backend
 * `sortBy` whitelist accepts, so the UI cannot offer a sort that silently no-ops.
 */
export const PRODUCT_SORT_OPTIONS: CatalogSortOption[] = [
  { key: 'newest', label: 'الأحدث إضافة', column: 'createdAt', direction: 'desc' },
  { key: 'price-asc', label: 'السعر: من الأقل للأعلى', column: 'basePriceCents', direction: 'asc' },
  { key: 'price-desc', label: 'السعر: من الأعلى للأقل', column: 'basePriceCents', direction: 'desc' },
  { key: 'best-selling', label: 'الأكثر مبيعاً', column: 'soldCount', direction: 'desc' },
  { key: 'stock-desc', label: 'الرصيد: الأكثر وفرة', column: 'availableStock', direction: 'desc' },
  { key: 'name-asc', label: 'الاسم: أ - ي', column: 'nameEn', direction: 'asc' },
];

/** Category facet for the filter bar (`GET /categories`). */
export interface CategoryOption {
  id: string;
  name: string;
}

/**
 * The catalogue table is server-paginated.
 *
 * This store used to request `?limit=100` once and then filter, sort and slice
 * the result in the browser while reporting `filtered.length` as the total, so
 * the pager lied whenever the catalogue exceeded the fetched window. Filtering,
 * sorting and paging are query parameters now and `meta.total` is the only
 * count the UI may show. The KPI cards come from `/admin/products/stats` because
 * they describe the whole catalogue, not the rows on screen.
 */
@Injectable({
  providedIn: 'root',
})
export class ProductService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = `${environment.apiUrl}/admin/products`;

  /** Guards against a slow earlier response overwriting a newer one. Each
   * endpoint needs its own counter: sharing one made a sidebar refresh cancel
   * the table request that was still in flight. */
  private requestId = 0;
  private auditRequestId = 0;
  private searchTimer: ReturnType<typeof setTimeout> | null = null;

  private readonly _products = signal<ProductInterface[]>([]);
  private readonly _total = signal<number>(0);
  private readonly _loading = signal<boolean>(false);
  private readonly _error = signal<string | null>(null);
  private readonly _stats = signal<CatalogStats | null>(null);
  private readonly _statsLoading = signal<boolean>(false);
  private readonly _audit = signal<AuditLogEntry[]>([]);
  private readonly _auditLoading = signal<boolean>(false);
  private readonly _selectedIds = signal<Set<string>>(new Set());

  readonly query = signal<CatalogFilterQuery>({
    search: '',
    categoryId: 'all',
    status: 'all',
    stockState: 'all',
  });

  readonly page = signal<number>(1);
  readonly pageSize = signal<number>(20);
  readonly sortKey = signal<string>('newest');

  readonly products = this._products.asReadonly();
  readonly totalItems = this._total.asReadonly();
  readonly loading = this._loading.asReadonly();
  readonly error = this._error.asReadonly();
  readonly stats = this._stats.asReadonly();
  readonly statsLoading = this._statsLoading.asReadonly();
  readonly auditTrail = this._audit.asReadonly();
  readonly auditLoading = this._auditLoading.asReadonly();
  readonly selectedIds = this._selectedIds.asReadonly();

  readonly totalPages = computed<number>(() =>
    Math.max(1, Math.ceil(this._total() / this.pageSize())),
  );

  readonly isAllSelected = computed<boolean>(() => {
    const list = this._products();
    if (list.length === 0) return false;
    const selected = this._selectedIds();
    return list.every((item) => selected.has(item.id));
  });

  /** `sortKey` is a preset; this is the (column, direction) pair it maps to. */
  private sort(): CatalogSortOption {
    const key = this.sortKey();
    return PRODUCT_SORT_OPTIONS.find((o) => o.key === key) ?? PRODUCT_SORT_OPTIONS[0];
  }

  private params(): HttpParams {
    const { search, categoryId, status, stockState } = this.query();
    const s = this.sort();
    return queryParams({
      page: this.page(),
      limit: this.pageSize(),
      sortBy: s.column,
      order: s.direction,
      q: search,
      categoryId,
      status,
      stockState,
    });
  }

  loadProducts(): Observable<ProductInterface[]> {
    const id = ++this.requestId;
    this._loading.set(true);
    this._error.set(null);

    return this.http
      .get<{ data: unknown[]; meta: { total: number } }>(this.apiUrl, {
        params: this.params(),
      })
      .pipe(
        map((res) => ({
          rows: (res?.data ?? []).map((raw) => this.mapRow(raw)),
          total: res?.meta?.total ?? 0,
        })),
        tap(({ rows, total }) => {
          if (id !== this.requestId) return;
          this._products.set(rows);
          this._total.set(total);
          this._selectedIds.update((current) => this.pruneSelection(current, rows));
          this._loading.set(false);
        }),
        catchError((err) => {
          if (id !== this.requestId) return of({ rows: [] as ProductInterface[], total: 0 });
          this._loading.set(false);
          // No local substitute: an outage must look like an outage.
          this._error.set(
            err?.error?.error?.message || 'تعذّر تحميل الكتالوج من الخادم.',
          );
          this._products.set([]);
          this._total.set(0);
          return of({ rows: [] as ProductInterface[], total: 0 });
        }),
        map(({ rows }) => rows),
      );
  }

  loadStats(): Observable<CatalogStats | null> {
    this._statsLoading.set(true);
    return this.http.get<{ data: CatalogStats }>(`${this.apiUrl}/stats`).pipe(
      map((res) => res?.data ?? null),
      tap((data) => {
        this._stats.set(data);
        this._statsLoading.set(false);
      }),
      catchError(() => {
        // A failed aggregate is a failed aggregate: the cards say so instead of
        // rendering zeroes that would look like a genuine "no products" reading.
        this._stats.set(null);
        this._statsLoading.set(false);
        return of(null);
      }),
    );
  }

  /**
   * Real change history from the `AuditLog` table (`GET /admin/audit-logs`).
   * The sidebar used to render an array that nothing ever wrote to, so it was
   * permanently empty while the database held hundreds of entries.
   */
  loadAuditTrail(limit = 8): Observable<AuditLogEntry[]> {
    const id = ++this.auditRequestId;
    this._auditLoading.set(true);
    return this.http
      .get<{ data: AuditLogEntry[] }>(`${environment.apiUrl}/admin/audit-logs`, {
        params: queryParams({ entity: 'Product', limit }),
      })
      .pipe(
        map((res) => res?.data ?? []),
        tap((rows) => {
          if (id !== this.auditRequestId) return;
          this._audit.set(rows);
          this._auditLoading.set(false);
        }),
        catchError(() => {
          if (id !== this.auditRequestId) return of([] as AuditLogEntry[]);
          this._audit.set([]);
          this._auditLoading.set(false);
          return of([] as AuditLogEntry[]);
        }),
      );
  }

  private mapRow(raw: any): ProductInterface {
    const state = raw.stockState as ApiStockState;
    const priceCents: number = raw.basePriceCents ?? 0;
    const compareCents: number | null = raw.compareAtPriceCents ?? null;
    const discounted = compareCents !== null && compareCents > priceCents;
    const publish = this.publishStatus(raw.status);
    const primaryImg = raw.images?.find((img: any) => img.isPrimary)?.url || raw.images?.[0]?.url || null;
    return {
      id: raw.id,
      name: raw.nameAr || raw.nameEn,
      subtitle: raw.nameEn ?? '',
      sku: raw.sku,
      slug: raw.slug ?? '',
      categoryId: raw.categoryId,
      imageUrl: primaryImg,
      category: raw.category?.nameAr ?? raw.category?.nameEn ?? '—',
      categorySlug: raw.category?.slug ?? '',
      onHand: raw.totalStock ?? 0,
      reserved: raw.reservedStock ?? 0,
      available: raw.availableStock ?? 0,
      safetyStock: raw.lowStockThreshold ?? 0,
      priceEgp: priceCents / 100,
      // Derived from the two real price columns, never invented.
      originalPriceEgp: discounted ? compareCents / 100 : undefined,
      discountPercent: discounted ? Math.round(((compareCents - priceCents) / compareCents) * 100) : undefined,
      publishStatus: publish,
      stockState: state,
      lotStatus: stockStateToLotStatus(state),
      statusLabel: catalogStatusLabel(state, publish),
      lastMovement: raw.lastMovement ?? null,
      tone: 'mint',
    };
  }

  /** `ProductStatus` is a closed enum in the schema; an archived row must not
   * be displayed as a draft, because the table offers different actions for it. */
  private publishStatus(status: string): PublishStatus {
    switch (status) {
      case 'LIVE':
        return 'live';
      case 'SCHEDULED':
        return 'scheduled';
      case 'ARCHIVED':
        return 'archived';
      default:
        return 'draft';
    }
  }

  private pruneSelection(current: Set<string>, rows: ProductInterface[]): Set<string> {
    const visible = new Set(rows.map((r) => r.id));
    const next = new Set<string>();
    for (const id of current) {
      if (visible.has(id)) next.add(id);
    }
    return next;
  }

  // ─────────────────────────── filter / pager mutators ───────────────────────────
  // Each reloads from the server; none filters or slices the loaded page.

  setSearch(search: string): void {
    const term = normalizeSearch(search);
    this.query.update((q) => ({ ...q, search: term }));
    this.page.set(1);
    if (this.searchTimer) clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => {
      this.searchTimer = null;
      this.loadProducts().subscribe();
    }, SEARCH_DEBOUNCE_MS);
  }

  /**
   * `?q=` from the URL, for the header search and the dashboard widgets that
   * link a SKU. A deep link is not typing: the term arrives whole, so it goes
   * straight into the first request instead of waiting out the debounce (and
   * any keystroke still in flight is dropped rather than racing it).
   */
  applyUrlSearch(term: string): void {
    if (this.searchTimer) {
      clearTimeout(this.searchTimer);
      this.searchTimer = null;
    }
    this.query.update((q) => ({ ...q, search: normalizeSearch(term) }));
    this.page.set(1);
    this.loadProducts().subscribe();
  }

  setCategory(categoryId: string): void {
    this.query.update((q) => ({ ...q, categoryId }));
    this.page.set(1);
    this.loadProducts().subscribe();
  }

  setStatus(status: string): void {
    this.query.update((q) => ({ ...q, status }));
    this.page.set(1);
    this.loadProducts().subscribe();
  }

  setStockState(stockState: string): void {
    this.query.update((q) => ({ ...q, stockState }));
    this.page.set(1);
    this.loadProducts().subscribe();
  }

  setSort(key: string): void {
    if (!PRODUCT_SORT_OPTIONS.some((o) => o.key === key)) return;
    this.sortKey.set(key);
    this.page.set(1);
    this.loadProducts().subscribe();
  }

  resetFilters(): void {
    if (this.searchTimer) {
      clearTimeout(this.searchTimer);
      this.searchTimer = null;
    }
    this.query.set({ search: '', categoryId: 'all', status: 'all', stockState: 'all' });
    this.sortKey.set('newest');
    this.page.set(1);
    this.loadProducts().subscribe();
  }

  setPage(page: number): void {
    const next = Math.min(Math.max(1, Math.trunc(page)), this.totalPages());
    if (next === this.page()) return;
    this.page.set(next);
    this.loadProducts().subscribe();
  }

  setPageSize(pageSize: number): void {
    this.pageSize.set(Math.min(100, Math.max(1, Math.trunc(pageSize))));
    this.page.set(1);
    this.loadProducts().subscribe();
  }

  // ─────────────────────────── selection ───────────────────────────

  toggleSelectAll(): void {
    const list = this._products();
    const current = new Set(this._selectedIds());
    if (this.isAllSelected()) {
      for (const item of list) current.delete(item.id);
    } else {
      for (const item of list) current.add(item.id);
    }
    this._selectedIds.set(current);
  }

  toggleSelectItem(id: string): void {
    const current = new Set(this._selectedIds());
    if (current.has(id)) {
      current.delete(id);
    } else {
      current.add(id);
    }
    this._selectedIds.set(current);
  }

  clearSelection(): void {
    this._selectedIds.set(new Set());
  }

  // ─────────────────────────── mutations ───────────────────────────
  // Writes go to the API and the list is re-read from the server afterwards;
  // there is no optimistic local insert anywhere in this store.

  /** Remove one row locally after a successful soft-delete (other tabs rely on SSE). */
  removeProductFromList(id: string): void {
    this._products.update((rows) => rows.filter((p) => p.id !== id));
    this._total.update((n) => Math.max(0, n - 1));
    const selected = new Set(this._selectedIds());
    selected.delete(id);
    this._selectedIds.set(selected);
  }

  /** Archiving is the reversible removal this API offers (`status: ARCHIVED`). */
  archiveProduct(id: string): Observable<unknown> {
    return this.http
      .patch<{ data: unknown }>(`${this.apiUrl}/${id}/status`, { status: 'ARCHIVED' })
      .pipe(tap(() => this.refreshAfterMutation()));
  }

  /** @deprecated Use {@link archiveProduct} — kept for callers migrating to archive naming. */
  deleteProduct(id: string): Observable<unknown> {
    return this.archiveProduct(id);
  }

  /** Restore an archived product back to draft (`status: DRAFT`). */
  restoreProduct(id: string): Observable<unknown> {
    return this.http
      .patch<{ data: unknown }>(`${this.apiUrl}/${id}/status`, { status: 'DRAFT' })
      .pipe(tap(() => this.refreshAfterMutation()));
  }

  /** Update or set the primary image of a product immediately. */
  updateProductPrimaryImage(productId: string, imageUrl: string): Observable<unknown> {
    return this.http
      .patch(`${this.apiUrl}/${productId}/primary-image`, { imageUrl })
      .pipe(tap(() => this.refreshAfterMutation()));
  }

  /** Bulk archive over the current selection — `POST /admin/products/bulk`. */
  bulkArchive(ids: string[]): Observable<{ affected: number }> {
    return this.http
      .post<{ data: { affected: number } }>(`${this.apiUrl}/bulk`, { ids, action: 'archive' })
      .pipe(
        map((res) => res?.data ?? { affected: 0 }),
        tap(() => this.refreshAfterMutation()),
      );
  }

  /** Any successful write invalidates both the page and the catalogue KPIs. */
  refreshAfterMutation(): void {
    this.clearSelection();
    this.loadProducts().subscribe();
    this.loadStats().subscribe();
    this.loadAuditTrail().subscribe();
  }
}
