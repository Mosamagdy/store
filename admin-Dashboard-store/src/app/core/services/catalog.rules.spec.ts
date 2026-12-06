import { LotStatusEnum } from '../models/enums/lot-status.enum';
import { ProductInterface } from '../models/interfaces/product.interface';
import { AuditLogEntry } from '../models/interfaces/audit-log.interface';
import {
  auditActionLabel,
  auditActionTone,
  auditActorName,
  auditFieldsText,
  catalogStatusLabel,
  csvCell,
  describeAudit,
  describeMovement,
  movementReasonLabel,
  normalizeSearch,
  STOCK_ALERT_SEVERITY_LABEL,
  stockAlertSeverity,
  stockStateLabel,
  stockStateToLotStatus,
  toCatalogCsv,
} from './catalog.rules';

/**
 * These functions are the single wording + serialization site for both the
 * catalogue and the inventory tables, so the interesting cases are the ones the
 * API actually sends: unknown reason codes, archived rows, prices in piastres
 * and cells that would otherwise be interpreted by a spreadsheet as formulas.
 */
describe('catalog.rules', () => {
  describe('stock state translation', () => {
    it('maps every value the backend enum can emit', () => {
      expect(stockStateToLotStatus('SAFE')).toBe(LotStatusEnum.Stable);
      expect(stockStateToLotStatus('LOW')).toBe(LotStatusEnum.Low);
      expect(stockStateToLotStatus('CRITICAL')).toBe(LotStatusEnum.Critical);
      expect(stockStateToLotStatus('OUT')).toBe(LotStatusEnum.Critical);
      expect(stockStateToLotStatus('DRAFT')).toBe(LotStatusEnum.Draft);
    });

    it('treats a missing state as unknown rather than inventing "in stock"', () => {
      // Regression: the first version compared against IN_STOCK/LOW_STOCK/
      // OUT_OF_STOCK, names the API never sends, so every row read "نفد المخزون".
      expect(stockStateToLotStatus(undefined)).toBe(LotStatusEnum.Draft);
      expect(stockStateLabel(undefined)).toBe('—');
      expect(stockStateLabel('SAFE')).toBe('متوفر');
    });
  });

  describe('catalogStatusLabel', () => {
    it('ignores publish status for any on-sale stock state', () => {
      expect(catalogStatusLabel('LOW', 'live')).toBe('منخفض');
      expect(catalogStatusLabel('OUT', undefined)).toBe('نفد المخزون');
    });

    it('separates an archived SKU from a draft, which the API conflates', () => {
      // computeStockState() returns DRAFT for both DRAFT and ARCHIVED rows.
      expect(catalogStatusLabel('DRAFT', 'draft')).toBe('مسودة');
      expect(catalogStatusLabel('DRAFT', 'archived')).toBe('مؤرشف');
      expect(catalogStatusLabel('DRAFT', undefined)).toBe('مسودة');
    });
  });

  describe('movement wording', () => {
    it('translates known reason codes and passes unknown ones through', () => {
      expect(movementReasonLabel('ADMIN_ADJUST_IN')).toBe('تسوية واردَة');
      expect(movementReasonLabel('ORDER_DISPATCH')).toBe('صرف مع الطلب');
      // An invented translation for a code we do not understand would misreport
      // the ledger, so the raw constant is the honest fallback.
      expect(movementReasonLabel('FUTURE_CODE')).toBe('FUTURE_CODE');
    });

    it('describes a movement with its real signed delta and balance', () => {
      expect(
        describeMovement({ at: 'x', reasonCode: 'ADMIN_ADJUST_IN', quantityDelta: 12, stockAfter: 58 }),
      ).toBe('تسوية واردَة +12 · الرصيد 58');
      expect(
        describeMovement({ at: 'x', reasonCode: 'ORDER_DISPATCH', quantityDelta: -3, stockAfter: 7 }),
      ).toBe('صرف مع الطلب -3 · الرصيد 7');
    });

    it('says nothing happened when the SKU has no ledger rows', () => {
      expect(describeMovement(null)).toBe('لا حركة مسجلة');
    });
  });

  describe('stock alert severity', () => {
    // The dashboard receives `availableStock` + `lowStockThreshold` only, so it
    // re-derives the same three-way split as `STOCK_STATE_SQL` in
    // backend/src/modules/inventory/stock-state.query.ts. These are the pins that
    // keep the two copies honest, including the server's own edge cases.
    it('calls an empty or negative shelf empty', () => {
      expect(stockAlertSeverity(0, 10)).toBe('out');
      expect(stockAlertSeverity(-4, 10)).toBe('out');
    });

    it('halves the product\'s own threshold, not a constant', () => {
      // threshold 10 → critical at or below 5
      expect(stockAlertSeverity(5, 10)).toBe('critical');
      expect(stockAlertSeverity(6, 10)).toBe('low');
      // threshold 40 → the same 5 units would be an emergency, 21 is merely low
      expect(stockAlertSeverity(20, 40)).toBe('critical');
      expect(stockAlertSeverity(21, 40)).toBe('low');
    });

    it('floors a fractional half exactly like FLOOR() in SQL', () => {
      // threshold 9 → FLOOR(9/2) = 4, so 5 units is low and not critical
      expect(stockAlertSeverity(4, 9)).toBe('critical');
      expect(stockAlertSeverity(5, 9)).toBe('low');
    });

    it('keeps a threshold of zero or less readable as one unit', () => {
      // GREATEST(1, …) in the server rule: with a threshold of 1 the only
      // flagged row is one unit on the shelf, and that is critical, never low.
      expect(stockAlertSeverity(1, 0)).toBe('critical');
      expect(stockAlertSeverity(1, 1)).toBe('critical');
      expect(stockAlertSeverity(1, 2)).toBe('critical');
      expect(stockAlertSeverity(2, 2)).toBe('low');
    });

    it('labels every severity in Arabic so no row can render untranslated', () => {
      expect(Object.keys(STOCK_ALERT_SEVERITY_LABEL)).toEqual(['out', 'critical', 'low']);
      expect(STOCK_ALERT_SEVERITY_LABEL['out']).toBe('نفد المخزون');
    });
  });

  describe('audit wording', () => {
    const entry = (over: Partial<AuditLogEntry> = {}): AuditLogEntry => ({
      id: 'a1',
      at: '2026-10-30T10:00:00.000Z',
      entity: 'Product',
      entityId: 'p1',
      action: 'UPDATE',
      actorType: 'USER',
      actor: 'Sarah Admin',
      changedFields: ['basePriceCents', 'nameAr'],
      ...over,
    });

    it('decomposes the compound actions the backend writes', () => {
      expect(auditActionLabel('UPDATE')).toBe('تعديل');
      expect(auditActionLabel('STATUS:LIVE')).toBe('تغيير الحالة: نشر');
      expect(auditActionLabel('STATUS:SCHEDULED')).toBe('تغيير الحالة: جدولة');
      expect(auditActionLabel('BULK:archive')).toBe('إجراء جماعي: أرشفة');
      expect(auditActionLabel('WEIRD')).toBe('WEIRD');
    });

    it('names the actor without claiming a human did a job\'s work', () => {
      expect(auditActorName(entry())).toBe('Sarah Admin');
      expect(auditActorName(entry({ actor: null, actorType: 'JOB' }))).toBe('مهمة مجدولة');
      expect(auditActorName(entry({ actor: null, actorType: 'SYSTEM' }))).toBe('النظام');
    });

    it('lists field names verbatim and admits when the row has none', () => {
      expect(auditFieldsText(entry())).toBe('basePriceCents, nameAr');
      expect(auditFieldsText(entry({ changedFields: [] }))).toBe('بدون حقول مسجلة');
    });

    it('tones by action so the icon cannot be decoration', () => {
      expect(auditActionTone('STATUS:LIVE')).toBe('ok');
      expect(auditActionTone('STATUS:DRAFT')).toBe('info');
      expect(auditActionTone('BULK:archive')).toBe('warn');
      expect(auditActionTone('CREATE')).toBe('ok');
      expect(auditActionTone('DELETE')).toBe('warn');
      expect(auditActionTone('UPDATE')).toBe('info');
    });

    it('composes the one-line description from the same pieces the row renders', () => {
      expect(describeAudit(entry())).toBe('Sarah Admin — تعديل · basePriceCents, nameAr');
    });
  });

  describe('CSV export', () => {
    const row = (over: Partial<ProductInterface> = {}): ProductInterface =>
      ({
        id: 'p1',
        name: 'سيروم مهدئ',
        subtitle: 'Soothing Elixir',
        sku: 'ELX-A001',
        slug: 'soothing-elixir',
        category: 'سيرومات',
        categorySlug: 'serums',
        onHand: 45,
        reserved: 5,
        available: 40,
        safetyStock: 10,
        priceEgp: 50,
        publishStatus: 'live',
        stockState: 'SAFE',
        lotStatus: LotStatusEnum.Stable,
        statusLabel: 'متوفر',
        lastMovement: { at: '2026-10-01T10:00:00.000Z', reasonCode: 'ADMIN_ADJUST_IN', quantityDelta: 10, stockAfter: 40 },
        tone: 'mint',
        ...over,
      }) as ProductInterface;

    it('quotes and escapes cells that contain separators', () => {
      expect(csvCell('a,b')).toBe('"a,b"');
      expect(csvCell('say "hi"')).toBe('"say ""hi"""');
      expect(csvCell('line\nbreak')).toBe('"line\nbreak"');
      expect(csvCell(42)).toBe('42');
    });

    it('neuters spreadsheet formula injection', () => {
      expect(csvCell('=HYPERLINK("http://evil")')).toContain("'=");
      expect(csvCell('+1')).toContain("'+");
      expect(csvCell('-1')).toContain("'-");
      expect(csvCell('@cmd')).toContain("'@");
    });

    it('exports one header plus one line per exported row', () => {
      const csv = toCatalogCsv([row(), row({ id: 'p2', sku: 'ELX-B002', lastMovement: null })]);
      const lines = csv.split('\n');
      expect(lines).toHaveLength(3);
      expect(lines[0]).toContain('lowStockThreshold');
      expect(lines[0]).toContain('lastMovementAt');
      expect(lines[1]).toContain('ELX-A001');
      expect(lines[1]).toContain('50'); // priceEgp, already divided by the mapper
      // A SKU with no movements exports an empty date, never a fabricated one.
      expect(lines[2].endsWith(',')).toBe(true);
    });
  });

  describe('normalizeSearch', () => {
    it('trims, strips control characters and caps the term length', () => {
      expect(normalizeSearch('  ELX-A001 ')).toBe('ELX-A001');
      expect(normalizeSearch('a\u0000b\u001Fc')).toBe('abc');
      expect(normalizeSearch('x'.repeat(200))).toHaveLength(80);
      expect(normalizeSearch('   ')).toBe('');
    });
  });
});
