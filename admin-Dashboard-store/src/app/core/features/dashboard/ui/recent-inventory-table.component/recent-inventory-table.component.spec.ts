import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RecentInventoryTableComponent } from './recent-inventory-table.component';
import { LedgerEntry } from '../../../../models/interfaces/inventory.interface';

function entry(partial: Partial<LedgerEntry> = {}): LedgerEntry {
  return {
    id: 'm1',
    at: '2026-11-09T07:00:00.000Z',
    type: 'ADJUST',
    reasonCode: 'ADMIN_ADJUST_IN',
    quantityDelta: 5,
    stockAfter: 55,
    product: { id: 'p1', sku: 'CR-100', nameAr: 'كريم مرطب' },
    ...partial,
  } as LedgerEntry;
}

describe('RecentInventoryTableComponent', () => {
  let fixture: ComponentFixture<RecentInventoryTableComponent>;
  let el: HTMLElement;

  function render(
    inputs: Partial<{ rows: LedgerEntry[] | null; loading: boolean; error: string | null }> = {},
  ): void {
    fixture = TestBed.createComponent(RecentInventoryTableComponent);
    fixture.componentRef.setInput('rows', inputs.rows ?? null);
    fixture.componentRef.setInput('loading', inputs.loading ?? false);
    fixture.componentRef.setInput('error', inputs.error ?? null);
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }

  beforeEach(() =>
    TestBed.configureTestingModule({
      imports: [RecentInventoryTableComponent],
      providers: [provideRouter([])],
    }),
  );

  it('says it is loading instead of showing a table nobody has fetched', () => {
    render({ loading: true });
    expect(el.querySelector('[role="status"]')).not.toBeNull();
    expect(el.querySelector('tbody')).toBeNull();
  });

  it('shows the failure where an outage used to look like a quiet warehouse', () => {
    render({ error: 'تعذّر الوصول إلى خدمة المخزون' });
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('تعذّر الوصول');
    expect(el.querySelector('tbody')).toBeNull();
  });

  it('renders exactly the columns a StockMovement can fill', () => {
    render({ rows: [entry()] });
    const headers = Array.from(el.querySelectorAll('thead th')).map((th) => th.textContent?.trim());
    expect(headers).toHaveLength(5);
    expect(headers).toContain('الرصيد بعدها');
    // The panel used to promise an actor name and a per-movement status; neither
    // exists on the server model, so neither may come back.
    expect(headers.join(' ')).not.toMatch(/الموظف|الحالة/);
    expect(el.querySelector('tbody tr')?.children).toHaveLength(5);
  });

  it('prints the row the ledger actually holds', () => {
    render({ rows: [entry()] });
    const row = el.querySelector('tbody tr');
    expect(row?.textContent).toContain('كريم مرطب');
    expect(row?.textContent).toContain('CR-100');
    // Reason codes are translated, balances are shown as stored.
    expect(row?.querySelector('.ri-reason')?.textContent?.trim()).toBe('تسوية واردَة');
    expect(row?.querySelector('.ri-after')?.textContent?.trim()).toBe('55');
  });

  it('marks direction by sign and colour, inbound and outbound alike', () => {
    render({ rows: [entry({ id: 'a', quantityDelta: 5 }), entry({ id: 'b', quantityDelta: -3 })] });
    const cells = Array.from(el.querySelectorAll('tbody tr td:nth-child(3)'));
    expect(cells[0].textContent?.trim()).toBe('+5');
    expect(cells[0].classList).toContain('ri-qty--in');
    expect(cells[1].textContent?.trim()).toBe('-3');
    expect(cells[1].classList).toContain('ri-qty--out');
  });

  it('keeps an unknown reason code visible rather than dropping it', () => {
    render({ rows: [entry({ reasonCode: 'FUTURE_CODE' })] });
    expect(el.querySelector('.ri-reason')?.textContent?.trim()).toBe('FUTURE_CODE');
  });

  it('calls an empty ledger empty', () => {
    render({ rows: [] });
    expect(el.querySelector('tbody')?.textContent).toContain('لا توجد حركات مسجلة');
  });

  it('links to the full ledger instead of paging inside the panel', () => {
    render({ rows: [entry()] });
    expect(el.querySelector('.ri-link')?.getAttribute('href')).toContain('/inventory');
  });
});
