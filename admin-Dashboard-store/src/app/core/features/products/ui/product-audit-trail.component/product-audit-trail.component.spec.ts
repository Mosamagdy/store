import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ProductAuditTrailComponent } from './product-audit-trail.component';
import { AuditLogEntry } from '../../../../models/interfaces/audit-log.interface';

/** Fixtures for `GET /admin/audit-logs` — test input shaped by the verified API
 * contract (`audit-query.service.ts`), not application data. */
function entry(over: Partial<AuditLogEntry> = {}): AuditLogEntry {
  return {
    id: 'a1',
    at: '2026-10-30T10:00:00.000Z',
    entity: 'Product',
    entityId: 'p1',
    action: 'UPDATE',
    actorType: 'USER',
    actor: 'Sarah Admin',
    changedFields: ['basePriceCents'],
    ...over,
  };
}

describe('ProductAuditTrailComponent', () => {
  let fixture: ComponentFixture<ProductAuditTrailComponent>;
  let component: ProductAuditTrailComponent;

  const text = () => (fixture.nativeElement as HTMLElement).textContent ?? '';

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [ProductAuditTrailComponent] });
    fixture = TestBed.createComponent(ProductAuditTrailComponent);
    component = fixture.componentInstance;
  });

  it('renders one row per real AuditLog entry and counts them honestly', () => {
    fixture.componentRef.setInput('entries', [entry(), entry({ id: 'a2', action: 'STATUS:LIVE' })]);
    fixture.detectChanges();

    const rows = (fixture.nativeElement as HTMLElement).querySelectorAll('.audit-item');
    expect(rows.length).toBe(2);
    // The badge states the number of rows fetched, so it cannot overclaim the table.
    expect(text()).toContain('جدول AuditLog');
    expect(text()).toContain('تعديل');
    expect(text()).toContain('تغيير الحالة: نشر');
    expect(text()).toContain('Sarah Admin');
    expect(text()).toContain('basePriceCents');
  });

  it('shows the empty state instead of a fabricated history when there are no rows', () => {
    fixture.componentRef.setInput('entries', []);
    fixture.componentRef.setInput('loading', false);
    fixture.detectChanges();
    expect(text()).toContain('لا توجد قيود تعديل مسجلة');
  });

  it('suppresses the empty state while the first fetch is still running', () => {
    fixture.componentRef.setInput('entries', []);
    fixture.componentRef.setInput('loading', true);
    fixture.detectChanges();
    expect(text()).toContain('جارٍ تحميل السجل من الخادم');
    expect(text()).not.toContain('لا توجد قيود تعديل مسجلة');
  });

  it('labels a job-authored row as a job, not as an admin', () => {
    fixture.componentRef.setInput('entries', [
      entry({ actor: null, actorType: 'JOB', action: 'STATUS:LIVE', changedFields: [] }),
    ]);
    fixture.detectChanges();
    expect(text()).toContain('مهمة مجدولة');
    expect(text()).toContain('بدون حقول مسجلة');
  });

  it('derives the row tone from the action so the icon is not decoration', () => {
    expect(component.tone(entry({ action: 'CREATE' }))).toBe('ok');
    expect(component.tone(entry({ action: 'BULK:archive' }))).toBe('warn');
    expect(component.tone(entry({ action: 'UPDATE' }))).toBe('info');
  });
});
