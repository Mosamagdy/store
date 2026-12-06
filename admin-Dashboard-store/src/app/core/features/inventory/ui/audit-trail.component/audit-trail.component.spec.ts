import { ComponentFixture, TestBed } from '@angular/core/testing';
import { AuditTrailComponent } from './audit-trail.component';
import { LedgerEntry } from '../../../../models/interfaces/inventory.interface';

/** Rows of `GET /admin/inventory/movements` (`RecentMovementRow` on the server). */
function entry(over: Partial<LedgerEntry> = {}): LedgerEntry {
  return {
    id: 'm1',
    at: '2026-10-01T10:00:00.000Z',
    type: 'ADJUST',
    reasonCode: 'ADMIN_ADJUST_IN',
    quantityDelta: 10,
    stockAfter: 40,
    product: { id: 'p1', sku: 'ELX-A001', nameAr: 'سيروم مهدئ' },
    ...over,
  };
}

describe('AuditTrailComponent', () => {
  let fixture: ComponentFixture<AuditTrailComponent>;
  let component: AuditTrailComponent;

  const cards = () =>
    (fixture.nativeElement as HTMLElement).querySelectorAll('.audit-card');
  const text = () => (fixture.nativeElement as HTMLElement).textContent ?? '';

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [AuditTrailComponent] });
    fixture = TestBed.createComponent(AuditTrailComponent);
    component = fixture.componentInstance;
  });

  it('renders server-written ledger rows with their real delta and balance', () => {
    fixture.componentRef.setInput('entries', [entry(), entry({ id: 'm2', quantityDelta: -3 })]);
    fixture.detectChanges();

    expect(cards().length).toBe(2);
    expect(text()).toContain('تسوية واردَة +10 · ELX-A001');
    expect(text()).toContain('الرصيد بعد الحركة 40 عبوة');
    // The copy must keep claiming the server writes the ledger, because it does.
    expect(text()).toContain('لا تُكتب أي حركة من المتصفح');
  });

  it('offers only the movement types that are actually present', () => {
    fixture.componentRef.setInput('entries', [
      entry(),
      entry({ id: 'm2', type: 'RESERVE', reasonCode: 'CHECKOUT_RESERVE' }),
    ]);
    fixture.detectChanges();

    expect(component.availableTypes().sort()).toEqual(['ADJUST', 'RESERVE']);
    const options = (fixture.nativeElement as HTMLElement).querySelectorAll('.filter-select option');
    // "كل الأنواع" plus the two real ones: no phantom filter values.
    expect(options.length).toBe(3);
  });

  it('narrows the drawer through its own filter control', () => {
    fixture.componentRef.setInput('entries', [
      entry(),
      entry({ id: 'm2', type: 'RESERVE' }),
      entry({ id: 'm3', type: 'RESERVE' }),
    ]);
    fixture.detectChanges();
    expect(cards().length).toBe(3);

    component.typeFilter.set('RESERVE');
    fixture.detectChanges();
    expect(cards().length).toBe(2);

    component.typeFilter.set('ALL_TYPES');
    fixture.detectChanges();
    expect(cards().length).toBe(0);
  });

  it('caps the drawer at eight rows so one section cannot grow unbounded', () => {
    const many = Array.from({ length: 12 }, (_, i) => entry({ id: `m${i}` }));
    fixture.componentRef.setInput('entries', many);
    fixture.detectChanges();
    expect(cards().length).toBe(8);
  });

  it('distinguishes intake from issue by the sign of the movement', () => {
    expect(component.tone(entry({ quantityDelta: 4 }))).toBe('ok');
    expect(component.tone(entry({ quantityDelta: -4 }))).toBe('warn');
    expect(component.tone(entry({ quantityDelta: 0 }))).toBe('ok');
  });

  it('shows an empty state when the ledger has no rows, not a seeded history', () => {
    fixture.componentRef.setInput('entries', []);
    fixture.componentRef.setInput('loading', false);
    fixture.detectChanges();
    expect(cards().length).toBe(0);
    expect(text()).toContain('لا توجد حركات مسجلة في الدفتر بعد');
  });

  it('reports that it is loading instead of claiming an empty ledger', () => {
    fixture.componentRef.setInput('entries', []);
    fixture.componentRef.setInput('loading', true);
    fixture.detectChanges();
    expect(text()).toContain('جارٍ تحميل الدفتر');
    expect(text()).not.toContain('لا توجد حركات مسجلة');
  });
});
