import { Injectable, computed, inject, signal } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, catchError, map, of, tap } from 'rxjs';
import { queryParams } from '../../../shared/utils/query-params';
import {
  InventoryInterface,
  InventoryQuery,
  InventorySortColumn,
  LedgerEntry,
  MovementResult,
  StockMovementDto,
} from '../../../models/interfaces/inventory.interface';
import { ApiStockState, ProductInterface } from '../../../models/interfaces/product.interface';
import {
  normalizeSearch,
  stockStateLabel,
  stockStateToLotStatus,
  toCatalogCsv,
} from '../../../services/catalog.rules';
import { environment } from '../../../../../environments/environment';

/** Milliseconds of typing to absorb before hitting the API. */
const SEARCH_DEBOUNCE_MS = 300;

/** Category facet source: `GET /admin/categories`. */
export interface CategoryOption {
  slug: string;
  nameAr: string;
}

/**
 * Inventory is a server-paginated table.
 *
 * The page used to fetch one unnamed page of products, filter and slice it in
 * the browser, and then report `filtered.length` as the total — which is why the
 * pager claimed 20 of 22 SKUs and page 2 looked empty. Filters, sorting and
 * paging are query parameters now, and `meta.total` from the API is the only
 * number the pager is allowed to show. KPIs come from `/summary` because they
 * describe the whole catalogue, not the 10 rows on screen.
 */
@Injectable({
  providedIn: 'root',
})
export class InventoryService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = `${environment.apiUrl}/admin/inventory`;

  /** Increments per request so a slow earlier response cannot overwrite a newer one. */
  private requestId = 0;
  private searchTimer: ReturnType<typeof setTimeout> | null = null;

  private readonly _rows = signal<ProductInterface[]>([]);
  private readonly _total = signal<number>(0);
  private readonly _loading = signal<boolean>(false);
  private readonly _error = signal<string | null>(null);
  private readonly _summary = signal<InventoryInterface | null>(null);
  private readonly _summaryLoading = signal<boolean>(false);
  private readonly _ledger = signal<LedgerEntry[]>([]);
  private readonly _ledgerLoading = signal<boolean>(false);
  private readonly _categories = signal<CategoryOption[]>([]);
  private readonly _selectedIds = signal<Set<string>>(new Set());

  readonly filters = signal<InventoryQuery>({
    search: '',
    category: 'all',
    state: 'all',
  });

  readonly page = signal<number>(1);
  readonly pageSize = signal<number>(10);
  readonly sortBy = signal<InventorySortColumn>('availableStock');
  readonly order = signal<'asc' | 'desc'>('asc');

  readonly rows = this._rows.asReadonly();
  readonly totalItems = this._total.asReadonly();
  readonly loading = this._loading.asReadonly();
  readonly error = this._error.asReadonly();
  readonly summary = this._summary.asReadonly();
  readonly summaryLoading = this._summaryLoading.asReadonly();
  readonly ledger = this._ledger.asReadonly();
  readonly ledgerLoading = this._ledgerLoading.asReadonly();
  readonly categories = this._categories.asReadonly();
  readonly selectedIds = this._selectedIds.asReadonly();

  readonly totalPages = computed<number>(() =>
    Math.max(1, Math.ceil(this._total() / this.pageSize())),
  );

  readonly isAllSelected = computed<boolean>(() => {
    const list = this._rows();
    if (list.length === 0) return false;
    const selected = this._selectedIds();
    return list.every((item) => selected.has(item.id));
  });

  // Environmental readings were removed: this API exposes no sensor feed, so the
  // banner rendered a hard-coded "cold chain 4°C" figure as if it were a reading.

  /** Query parameters for the current view; `all` means "do not filter". */
  private params(): HttpParams {
    const { search, category, state } = this.filters();
    return queryParams({
      page: this.page(),
      limit: this.pageSize(),
      sortBy: this.sortBy(),
      order: this.order(),
      q: search,
      category,
      state,
    });
  }

  loadInventory(): Observable<ProductInterface[]> {
    const id = ++this.requestId;
    this._loading.set(true);
    this._error.set(null);

    return this.http
      .get<{ data: unknown[]; meta: { total: number } }>(this.apiUrl, { params: this.params() })
      .pipe(
        map((res) => ({
          rows: (res?.data ?? []).map((raw) => this.mapRow(raw)),
          // The API count is the only total the pager may show.
          total: res?.meta?.total ?? 0,
        })),
        tap(({ rows, total }) => {
          // A stale response is dropped outright rather than painted over a newer view.
          if (id !== this.requestId) return;
          this._rows.set(rows);
          this._total.set(total);
          this._selectedIds.update((current) => this.pruneSelection(current, rows));
          this._loading.set(false);
        }),
        catchError((err) => {
          if (id !== this.requestId) return of({ rows: [] as ProductInterface[], total: 0 });
          this._loading.set(false);
          // No cached fallback and no empty-array silence: the table shows an error
          // state so a failed API can never be mistaken for an empty catalogue.
          this._error.set(
            err?.error?.error?.message || 'تعذّر الوصول إلى خدمة المخزون. تُعرض حالة الخطأ بدل البيانات.',
          );
          this._rows.set([]);
          this._total.set(0);
          return of({ rows: [] as ProductInterface[], total: 0 });
        }),
        map(({ rows }) => rows),
      );
  }

  loadSummary(): Observable<InventoryInterface | null> {
    this._summaryLoading.set(true);
    return this.http.get<{ data: InventoryInterface }>(`${this.apiUrl}/summary`).pipe(
      map((res) => res?.data ?? null),
      tap((data) => {
        this._summary.set(data);
        this._summaryLoading.set(false);
      }),
      catchError(() => {
        // The cards distinguish "still computing" from "the endpoint failed"; a
        // null summary must never render as a catalogue of zeros.
        this._summary.set(null);
        this._summaryLoading.set(false);
        return of(null);
      }),
    );
  }

  /** Recent ledger entries — the real "سجل حركة المخزون" behind the drawer. */
  loadLedger(limit = 20): Observable<LedgerEntry[]> {
    this._ledgerLoading.set(true);
    return this.http
      .get<{ data: LedgerEntry[] }>(`${this.apiUrl}/movements`, {
        params: queryParams({ limit }),
      })
      .pipe(
        map((res) => res?.data ?? []),
        tap((rows) => {
          this._ledger.set(rows);
          this._ledgerLoading.set(false);
        }),
        catchError(() => {
          this._ledger.set([]);
          this._ledgerLoading.set(false);
          return of([]);
        }),
      );
  }

  /**
   * Category facet options. The result is written into the `categories` signal
   * as well as returned: the page subscribes once on init and binds the dropdown
   * to the signal, so mapping without storing left the filter permanently empty.
   */
  loadCategories(): Observable<CategoryOption[]> {
    return this.http
      .get<{ data: CategoryOption[] }>(`${environment.apiUrl}/admin/categories`)
      .pipe(
        map((res) =>
          (res?.data ?? [])
            .filter((c) => c && c.slug)
            .map((c) => ({ slug: c.slug, nameAr: c.nameAr })),
        ),
        tap((rows) => this._categories.set(rows)),
        catchError(() => {
          // An unavailable facet degrades to "no options", not to fake categories.
          this._categories.set([]);
          return of([]);
        }),
      );
  }

  private mapRow(raw: any): ProductInterface {
    const state = raw.stockState as ApiStockState;
    return {
      id: raw.id,
      name: raw.nameAr || raw.nameEn,
      subtitle: raw.nameEn ?? '',
      sku: raw.sku,
      slug: raw.slug ?? '',
      category: raw.category?.nameAr ?? '—',
      categorySlug: raw.category?.slug ?? '',
      // `totalStock` is the physical count; `availableStock` is already net of the
      // reservation, so the two are displayed side by side and never re-subtracted.
      onHand: raw.totalStock ?? 0,
      reserved: raw.reservedStock ?? 0,
      available: raw.availableStock ?? 0,
      safetyStock: raw.lowStockThreshold ?? 0,
      priceEgp: (raw.basePriceCents ?? 0) / 100,
      publishStatus: raw.status === 'LIVE' ? 'live' : 'draft',
      stockState: state,
      lotStatus: stockStateToLotStatus(state),
      statusLabel: stockStateLabel(state),
      lastMovement: raw.lastMovement ?? null,
      tone: 'mint',
    };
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
  // Each one reloads from the server; none of them filters the loaded page.

  setSearch(search: string): void {
    const term = normalizeSearch(search);
    this.filters.update((f) => ({ ...f, search: term }));
    this.page.set(1);
    if (this.searchTimer) clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => {
      this.searchTimer = null;
      this.loadInventory().subscribe();
    }, SEARCH_DEBOUNCE_MS);
  }

  setCategory(category: string): void {
    this.filters.update((f) => ({ ...f, category }));
    this.page.set(1);
    this.loadInventory().subscribe();
  }

  setState(state: string): void {
    this.filters.update((f) => ({ ...f, state }));
    this.page.set(1);
    // Lowest-first is only meaningful while "low stock" is the filter in play.
    if (state === 'LOW') this.order.set('asc');
    this.loadInventory().subscribe();
  }

  setSort(sortBy: InventorySortColumn): void {
    this.sortBy.set(sortBy);
    this.page.set(1);
    this.loadInventory().subscribe();
  }

  toggleOrder(): void {
    this.order.set(this.order() === 'asc' ? 'desc' : 'asc');
    this.loadInventory().subscribe();
  }

  resetFilters(): void {
    this.filters.set({ search: '', category: 'all', state: 'all' });
    this.sortBy.set('availableStock');
    this.order.set('asc');
    this.page.set(1);
    this.loadInventory().subscribe();
  }

  setPage(page: number): void {
    const next = Math.min(Math.max(1, Math.trunc(page)), this.totalPages());
    if (next === this.page()) return;
    this.page.set(next);
    this.loadInventory().subscribe();
  }

  setPageSize(pageSize: number): void {
    this.pageSize.set(Math.min(100, Math.max(1, Math.trunc(pageSize))));
    this.page.set(1);
    this.loadInventory().subscribe();
  }

  // ─────────────────────────── selection ───────────────────────────

  toggleSelectAll(): void {
    const list = this._rows();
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

  // ─────────────────────────── actions ───────────────────────────

  /**
   * The ledger is written by the API alone. `issue` is a negative delta, and the
   * backend rejects anything that would drive `totalStock`/`availableStock` below
   * zero with a readable 400 — which is the overselling guard, enforced where the
   * stock actually lives rather than as a client-side toggle.
   */
  adjustStock(dto: StockMovementDto): Observable<MovementResult> {
    const delta = dto.quantity * (dto.kind === 'issue' ? -1 : 1);
    return this.http
      .post<{ data: unknown }>(`${this.apiUrl}/adjust`, {
        productId: dto.itemId,
        delta,
        note: dto.reason,
      })
      .pipe(
        map(() => ({ ok: true }) as MovementResult),
        tap(() => {
          this.loadInventory().subscribe();
          this.loadSummary().subscribe();
        }),
        catchError((err) => {
          const message =
            err?.error?.error?.message || 'رفض الخادم حركة المخزون.';
          this._error.set(message);
          return of({ ok: false, reason: message } as MovementResult);
        }),
      );
  }

  exportCsv(): string {
    return toCatalogCsv(this._rows());
  }

  /** Per-product stock ledger (`GET /admin/inventory/:productId/movements`). */
  loadProductMovements(productId: string): Observable<LedgerEntry[]> {
    this._ledgerLoading.set(true);
    return this.http
      .get<{ data: LedgerEntry[] }>(`${this.apiUrl}/${productId}/movements`, {
        params: { limit: 50 },
      })
      .pipe(
        map((res) => (Array.isArray(res?.data) ? res.data : [])),
        tap((rows) => {
          this._ledger.set(rows);
          this._ledgerLoading.set(false);
        }),
        catchError(() => {
          this._ledger.set([]);
          this._ledgerLoading.set(false);
          return of([]);
        }),
      );
  }
}
