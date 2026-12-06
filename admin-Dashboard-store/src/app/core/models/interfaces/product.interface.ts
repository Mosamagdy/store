import { LotStatusEnum } from '../enums/lot-status.enum';

export type ProductTone = 'sand' | 'mint' | 'rose' | 'sky' | 'lilac' | 'stone';
/** `ProductStatus` from the API, in the UI's own spelling. */
export type PublishStatus = 'live' | 'draft' | 'scheduled' | 'archived';

/**
 * Verified backend contract (backend/src/modules/inventory/stock-state.util.ts).
 * Everything the stock columns used to invent — warehouse location, lot codes,
 * expiry dates, barcodes, "days supply" — has no column in this schema, so none
 * of it appears here. See DASHBOARD_AUDIT_REPORT.md section C.
 */
export type ApiStockState = 'SAFE' | 'LOW' | 'CRITICAL' | 'DRAFT' | 'OUT';

/** Newest row of the stock ledger (`StockMovement`), i.e. the real audit trail. */
export interface ProductMovement {
  at: string;
  reasonCode: string;
  quantityDelta: number;
  stockAfter: number;
}

export interface ProductInterface {
  id: string;
  /** `nameAr` — the display name in this RTL panel. */
  name: string;
  /** `nameEn` — secondary line. */
  subtitle: string;
  sku: string;
  slug: string;
  categoryId?: string;
  imageUrl?: string | null;
  /** Category display name (`category.nameAr`). */
  category: string;
  /** Category slug, so the filter dropdown and the API agree. */
  categorySlug: string;
  /** Physical count (`totalStock`). */
  onHand: number;
  /** Units held by open orders; already excluded from `available`. */
  reserved: number;
  /** `availableStock` exactly as the API reports it. */
  available: number;
  /** `lowStockThreshold` — per SKU, never a global constant. */
  safetyStock: number;
  priceEgp: number;
  originalPriceEgp?: number;
  discountPercent?: number;
  publishStatus?: PublishStatus;
  stockState: ApiStockState;
  lotStatus: LotStatusEnum;
  statusLabel: string;
  lastMovement: ProductMovement | null;
  tone: ProductTone;
}

/** Columns `GET /admin/products?sortBy=` accepts (backend DTO whitelist). */
export type ProductSortColumn =
  | 'createdAt'
  | 'nameEn'
  | 'basePriceCents'
  | 'soldCount'
  | 'availableStock';

/**
 * Filters that become query parameters. There is no `priceRange` and no local
 * `stockLevel`: the API only classifies stock against each SKU's own threshold,
 * so the facet exposes exactly the states it can resolve (`in`/`low`/`out`).
 */
export interface CatalogFilterQuery {
  search: string;
  /** Category id (uuid) — what `GET /admin/products?categoryId=` expects. */
  categoryId: string;
  /** `ProductStatus` as the API spells it, or `all`. */
  status: string;
  /** `all` | `in` | `low` | `out`. */
  stockState: string;
}

/** `GET /admin/products/stats` — aggregated in SQL over the whole catalogue. */
export interface CatalogStats {
  totalCount: number;
  liveCount: number;
  draftCount: number;
  scheduledCount: number;
  archivedCount: number;
  alertCount: number;
  /** Integer piastres; the UI divides by 100. */
  marketValueCents: number;
}
