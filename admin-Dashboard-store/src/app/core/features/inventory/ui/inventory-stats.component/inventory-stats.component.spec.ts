import { ComponentFixture, TestBed } from '@angular/core/testing';
import { InventoryStatsComponent } from './inventory-stats.component';
import { InventoryInterface } from '../../../../models/interfaces/inventory.interface';

describe('InventoryStatsComponent', () => {
  let component: InventoryStatsComponent;
  let fixture: ComponentFixture<InventoryStatsComponent>;

  /** A real `GET /admin/inventory/summary` payload — catalogue-wide integers,
   * with money in piastres like every other endpoint in this project. */
  const stats: InventoryInterface = {
    totalSkus: 6,
    outOfStock: 1,
    lowStock: 2,
    reservedUnits: 14,
    totalUnits: 214,
    availableUnits: 200,
    stockValueCents: 8462050,
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [InventoryStatsComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(InventoryStatsComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('stats', stats);
    fixture.detectChanges();
  });

  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const numbers = (): string[] =>
    Array.from(el().querySelectorAll('.stat-main-number .num')).map((n) => n.textContent?.trim() ?? '');

  it('renders one server figure per card, in a stable order', () => {
    expect(component).toBeTruthy();
    expect(numbers()).toEqual(['6', '214', '14', '200', '3', '84,621']);
  });

  it('renders exactly six cards, no invented filler', () => {
    expect(el().querySelectorAll('.stat-card')).toHaveLength(6);
  });

  it('sums low and out-of-stock SKUs for the replenishment alert', () => {
    expect(component.lowAndOutOfStock()).toBe(3);
    expect(el().textContent).toContain('2 منخفض');
    expect(el().textContent).toContain('1 نافد');
  });

  it('converts integer piastres into EGP rather than printing cents', () => {
    // 8,462,050 piastres = 84,620.50 EGP, rounded to a whole pound for display.
    expect(component.stockValueEgp()).toBe(84621);
  });

  it('recomputes when the summary refreshes', () => {
    fixture.componentRef.setInput('stats', { ...stats, totalSkus: 9, stockValueCents: 100 });
    fixture.detectChanges();
    expect(numbers()[0]).toBe('9');
    expect(numbers()[5]).toBe('1');
  });

  it('says it is still computing while the summary is in flight', () => {
    fixture.componentRef.setInput('stats', null);
    fixture.componentRef.setInput('loading', true);
    fixture.detectChanges();
    // Regression: a null summary used to render zeroes, which read as an empty
    // warehouse rather than as a request that had not answered yet.
    expect(el().querySelector('.stat-placeholder')).toBeTruthy();
    expect(numbers()).toEqual([]);
    expect(el().textContent).toContain('جارٍ حساب');
  });

  it('says it failed when the summary endpoint returned an error', () => {
    fixture.componentRef.setInput('stats', null);
    fixture.componentRef.setInput('loading', false);
    fixture.detectChanges();
    expect(el().textContent).toContain('تعذّر تحميل');
  });

  it('states that the SKU count is a direct database count', () => {
    // The card replaced a count of whatever rows the browser held.
    expect(el().textContent).toContain('عدّ مباشر من قاعدة البيانات');
  });
});
