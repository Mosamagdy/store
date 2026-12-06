import { ApiStockState } from './product.interface';

export type MovementKind = 'issue' | 'receive';

/**
 * The filter bar maps one-to-one onto `/admin/inventory` query parameters, so
 * there is no `location` facet: the schema has no warehouse column to filter on.
 */
export interface InventoryQuery {
  search: string;
  /** Category slug, or 'all'. */
  category: string;
  /** Derived stock state, or 'all'. */
  state: string;
}

export type InventorySortColumn = 'availableStock' | 'totalStock' | 'sku' | 'nameEn';

export interface InventoryQueryModel extends InventoryQuery {
  page: number;
  pageSize: number;
  sortBy: InventorySortColumn;
  order: 'asc' | 'desc';
}

/** `GET /admin/inventory/summary` — catalogue-wide, not page-wide. */
export interface InventoryInterface {
  totalSkus: number;
  outOfStock: number;
  lowStock: number;
  reservedUnits: number;
  totalUnits: number;
  availableUnits: number;
  /** Integer piastres; display divides by 100. */
  stockValueCents: number;
}

export interface StockMovementDto {
  itemId: string;
  kind: MovementKind;
  quantity: number;
  reason: string;
}

export type MovementResult = { ok: true } | { ok: false; reason: string };

/** One row of `GET /admin/inventory/movements` — the real stock ledger. */
export interface LedgerEntry {
  id: string;
  at: string;
  type: string;
  reasonCode: string;
  quantityDelta: number;
  stockAfter: number;
  product: { id: string; sku: string; nameAr: string };
}

export const STOCK_STATE_OPTIONS: { value: ApiStockState | 'all'; label: string }[] = [
  { value: 'all', label: 'كل الحالات' },
  { value: 'SAFE', label: 'متوفر' },
  { value: 'LOW', label: 'منخفض' },
  { value: 'CRITICAL', label: 'حرج' },
  { value: 'OUT', label: 'نفد المخزون' },
  { value: 'DRAFT', label: 'مسودة' },
];
