import { LotStatusEnum } from '../models/enums/lot-status.enum';
import { ApiStockState, ProductInterface, ProductMovement, PublishStatus } from '../models/interfaces/product.interface';
import { AuditLogEntry } from '../models/interfaces/audit-log.interface';

/**
 * The rules module used to also hold the client-side catalogue engine:
 * `filterItems`, `paginate`, `inventoryStats`, `planMovement`, `stockLevel`,
 * `validateProduct`, `salesSeries`, `topProducts` and their helpers. Every one of
 * them computed business numbers from rows already loaded in the browser, which
 * is exactly what made the inventory pager lie (`meta.total` was ignored and the
 * table reported 20 SKUs of 22). Those responsibilities now live in the API, so
 * only the genuinely presentational rules below remain. See DASHBOARD_AUDIT_REPORT.md §G.
 */

/** `/admin/inventory` `stockState` → the lot-status token the CSS classes use. */
const STOCK_STATE_LOT_STATUS: Record<ApiStockState, LotStatusEnum> = {
  SAFE: LotStatusEnum.Stable,
  LOW: LotStatusEnum.Low,
  CRITICAL: LotStatusEnum.Critical,
  OUT: LotStatusEnum.Critical,
  DRAFT: LotStatusEnum.Draft,
};

const STOCK_STATE_LABEL: Record<ApiStockState, string> = {
  SAFE: 'متوفر',
  LOW: 'منخفض',
  CRITICAL: 'حرج',
  OUT: 'نفد المخزون',
  DRAFT: 'مسودة',
};

/**
 * `StockMovement.reasonCode` is a machine constant (backend
 * `inventory/constants/reason-codes.ts`); this is its only translation site.
 * Unknown codes fall through to the raw value rather than being renamed into
 * something plausible.
 */
const MOVEMENT_REASON_LABEL: Record<string, string> = {
  CHECKOUT_RESERVE: 'حجز لسلة شراء',
  CHECKOUT_RELEASE: 'تحرير حجز السلة',
  ORDER_DISPATCH: 'صرف مع الطلب',
  ORDER_RETURN: 'إرجاع للرف',
  ADMIN_ADJUST_IN: 'تسوية واردَة',
  ADMIN_ADJUST_OUT: 'تسوية صادرة',
  IMPORT_INITIAL: 'رصيد افتتاحي',
};

export function stockStateToLotStatus(state: ApiStockState | undefined): LotStatusEnum {
  if (!state) return LotStatusEnum.Draft;
  return STOCK_STATE_LOT_STATUS[state];
}

export function stockStateLabel(state: ApiStockState | undefined): string {
  if (!state) return '—';
  return STOCK_STATE_LABEL[state];
}

/**
 * The catalogue table's stock pill. `DRAFT` is the API's way of saying "this SKU
 * is not on sale"; for an archived row calling it a draft would be wrong, so the
 * publish status decides which of the two not-on-sale words to use.
 */
export function catalogStatusLabel(state: ApiStockState, publish: PublishStatus | undefined): string {
  if (state !== 'DRAFT') return STOCK_STATE_LABEL[state];
  return publish === 'archived' ? 'مؤرشف' : STOCK_STATE_LABEL['DRAFT'];
}

export function movementReasonLabel(reasonCode: string): string {
  return MOVEMENT_REASON_LABEL[reasonCode] ?? reasonCode;
}

export type StockAlertSeverity = 'out' | 'critical' | 'low';

/**
 * How urgent a low-stock row is, measured against the product's OWN threshold.
 *
 * The dashboard API returns `availableStock` and `lowStockThreshold` but not a
 * severity, so the browser derives it with the same three-way split the server
 * uses (`STOCK_STATE_SQL` in `backend/src/modules/inventory/stock-state.query.ts`:
 * `<= 0` empty, `<= max(1, floor(threshold / 2))` critical, otherwise low). The
 * two copies are pinned together by the tests in catalog.rules.spec.ts; a single
 * constant ceiling in the UI would mislabel a bulk item whose threshold is higher.
 *
 * Precondition: it is only ever asked about rows the server already flagged
 * (`availableStock <= lowStockThreshold`). A healthy row never reaches it, which
 * is why there is no fourth value for "enough on the shelf".
 */
export function stockAlertSeverity(availableStock: number, lowStockThreshold: number): StockAlertSeverity {
  if (availableStock <= 0) return 'out';
  if (availableStock <= Math.max(1, Math.floor(lowStockThreshold / 2))) return 'critical';
  return 'low';
}

export const STOCK_ALERT_SEVERITY_LABEL: Record<StockAlertSeverity, string> = {
  out: 'نفد المخزون',
  critical: 'حرج',
  low: 'منخفض',
};

/** `+12 · الرصيد 58` — the ledger numbers, never a invented sentence. */
export function describeMovement(movement: ProductMovement | null): string {
  if (!movement) return 'لا حركة مسجلة';
  const sign = movement.quantityDelta > 0 ? '+' : '';
  return `${movementReasonLabel(movement.reasonCode)} ${sign}${movement.quantityDelta} · الرصيد ${movement.stockAfter}`;
}

export function csvCell(value: string | number): string {
  const raw = String(value);
  // Spreadsheet formula injection guard: a leading =/+/-/@ is neutered.
  const guarded = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\n]/.test(guarded)) {
    return `"${guarded.replace(/"/g, '""')}"`;
  }
  return guarded;
}

/**
 * Export of the rows the table is showing. It is deliberately scoped to the
 * current page: the API paginates server-side, so the browser never holds the
 * whole catalogue and must not imply that it does. Both the inventory table and
 * the catalogue table render the same columns, so they share one serializer.
 */
export function toCatalogCsv(items: readonly ProductInterface[]): string {
  const header = ['sku', 'name', 'totalStock', 'reserved', 'available', 'lowStockThreshold', 'priceEgp', 'stockState', 'lastMovementAt'];
  const lines = items.map((item) =>
    [
      item.sku,
      item.name,
      item.onHand,
      item.reserved,
      item.available,
      item.safetyStock,
      item.priceEgp,
      item.stockState,
      item.lastMovement?.at ?? '',
    ]
      .map(csvCell)
      .join(','),
  );
  return [header.join(','), ...lines].join('\n');
}

/**
 * `AuditLog.action` as the backend writes it (`admin-products.service.ts`,
 * `order-status.service.ts`, …) in the admin's own words. `STATUS:*` and
 * `BULK:*` are compound, so they are decomposed instead of being guessed at.
 */
const AUDIT_ACTION_LABEL: Record<string, string> = {
  CREATE: 'إنشاء',
  UPDATE: 'تعديل',
  DEACTIVATE: 'إيقاف',
  DELETE: 'حذف',
  DUPLICATE: 'نسخ',
  PROMO: 'ترقية ترويجية',
  live: 'نشر',
  draft: 'إرجاع لمسودة',
  archive: 'أرشفة',
  feature_on: 'تمييز',
  feature_off: 'إلغاء التمييز',
};

const AUDIT_STATUS_LABEL: Record<string, string> = {
  LIVE: 'نشر',
  DRAFT: 'مسودة',
  ARCHIVED: 'أرشفة',
  SCHEDULED: 'جدولة',
};

export function auditActionLabel(action: string): string {
  if (action.startsWith('STATUS:')) {
    const status = action.slice('STATUS:'.length);
    return `تغيير الحالة: ${AUDIT_STATUS_LABEL[status] ?? status}`;
  }
  if (action.startsWith('BULK:')) {
    const verb = action.slice('BULK:'.length);
    return `إجراء جماعي: ${AUDIT_ACTION_LABEL[verb] ?? verb}`;
  }
  return AUDIT_ACTION_LABEL[action] ?? action;
}

/** Who wrote the row: a named admin, or the job/system that did. */
export function auditActorName(entry: AuditLogEntry): string {
  return entry.actor ?? (entry.actorType === 'JOB' ? 'مهمة مجدولة' : 'النظام');
}

/**
 * Field names the audit row lists are API column names; they stay untranslated,
 * because inventing an Arabic alias for `basePriceCents` would make the entry
 * impossible to trace back to the schema.
 */
export function auditFieldsText(entry: AuditLogEntry): string {
  return entry.changedFields.length > 0 ? entry.changedFields.join(', ') : 'بدون حقول مسجلة';
}

/** Single-line form, used for the row's accessible description. */
export function describeAudit(entry: AuditLogEntry): string {
  return `${auditActorName(entry)} — ${auditActionLabel(entry.action)} · ${auditFieldsText(entry)}`;
}

/**
 * The row icon is chosen from the action the backend actually wrote, so nothing
 * in the sidebar can be a decoration that lies about what happened.
 */
export function auditActionTone(action: string): 'info' | 'warn' | 'ok' {
  if (action.startsWith('STATUS:')) return action.endsWith(':LIVE') ? 'ok' : 'info';
  if (action.startsWith('BULK:')) return 'warn';
  if (action === 'DELETE' || action === 'DEACTIVATE') return 'warn';
  if (action === 'CREATE' || action === 'DUPLICATE') return 'ok';
  return 'info';
}

/** Search terms are trimmed and length-capped before they hit the query string. */
export function normalizeSearch(value: string): string {
  return value.replace(/[\u0000-\u001F]/g, '').trim().slice(0, 80);
}
