import { ComponentFixture, TestBed } from '@angular/core/testing';
import { InventoryTableComponent } from './inventory-table.component';
import { ProductInterface } from '../../../../models/interfaces/product.interface';
import { LotStatusEnum } from '../../../../models/enums/lot-status.enum';

/** Test input mirroring a mapped `GET /admin/inventory` row. */
function product(over: Partial<ProductInterface> = {}): ProductInterface {
  return {
    id: 'i-1',
    name: 'مطهر مختبري',
    subtitle: 'Lab Antiseptic',
    sku: 'ELX-B002',
    slug: 'lab-antiseptic',
    category: 'مطهرات',
    categorySlug: 'antiseptics',
    onHand: 20,
    reserved: 0,
    available: 20,
    safetyStock: 25,
    priceEgp: 30,
    publishStatus: 'live',
    stockState: 'LOW',
    lotStatus: LotStatusEnum.Low,
    statusLabel: 'منخفض',
    lastMovement: { at: '2026-10-02T09:00:00.000Z', reasonCode: 'ADMIN_ADJUST_OUT', quantityDelta: -5, stockAfter: 20 },
    tone: 'stone',
    ...over,
  };
}

describe('InventoryTableComponent', () => {
  let fixture: ComponentFixture<InventoryTableComponent>;
  let component: InventoryTableComponent;

  const el = () => fixture.nativeElement as HTMLElement;
  const text = () => el().textContent ?? '';
  const rows = () => el().querySelectorAll('tbody tr');

  function inputs(partial: Partial<Record<string, unknown>> = {}): void {
    const base: Record<string, unknown> = {
      products: [product()],
      totalItems: 22,
      currentPage: 1,
      totalPages: 3,
      pageSize: 10,
      selectedIds: new Set<string>(),
      isAllSelected: false,
      error: null,
      loading: false,
      ...partial,
    };
    Object.entries(base).forEach(([key, value]) => fixture.componentRef.setInput(key, value));
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [InventoryTableComponent] });
    fixture = TestBed.createComponent(InventoryTableComponent);
    component = fixture.componentInstance;
  });

  it('renders a row per product on the server page it was given', () => {
    inputs({ products: [product(), product({ id: 'i-2' }), product({ id: 'i-3' })] });
    fixture.detectChanges();
    expect(rows().length).toBe(3);
    expect(text()).toContain('ELX-B002');
    expect(text()).toContain('منخفض');
  });

  it('drops the columns this schema cannot fill', () => {
    inputs();
    fixture.detectChanges();
    // Lot codes, expiry dates, barcodes, storage location and "days supply" were
    // all invented; the API has no column for any of them.
    expect(text()).not.toContain('تاريخ الصلاحية');
    expect(text()).not.toContain('باركود');
    expect(text()).not.toContain('المستودع');
    expect(text()).not.toContain('أيام تغطية');
  });

  it('shows the window against meta.total, not the rows on screen', () => {
    // The pager bug this rewrite fixed: the footer used to report the length of
    // the filtered array, so 10 loaded rows looked like 10 SKUs in the store.
    inputs();
    fixture.detectChanges();
    expect(component.rangeStart()).toBe(1);
    expect(component.rangeEnd()).toBe(10);
    expect(text()).toContain('1–10');
    expect(text()).toContain('22');
    expect(text()).toContain('1 / 3');
  });

  it('clamps the reported range to the real total on the last page', () => {
    inputs({ currentPage: 3 });
    fixture.detectChanges();
    expect(component.rangeStart()).toBe(21);
    expect(component.rangeEnd()).toBe(22);
  });

  it('prints the newest ledger movement instead of a canned phrase', () => {
    inputs();
    fixture.detectChanges();
    expect(component.movementText(product())).toBe('تسوية صادرة -5 · الرصيد 20');
    expect(text()).toContain('تسوية صادرة -5 · الرصيد 20');
  });

  it('states that a SKU has no movement rather than implying one', () => {
    inputs({ products: [product({ lastMovement: null })] });
    fixture.detectChanges();
    expect(text()).toContain('لا حركة مسجلة');
  });

  it('offers the action the stock state calls for', () => {
    inputs({
      products: [
        product({ id: 'a', stockState: 'OUT', available: 0, lotStatus: LotStatusEnum.Critical }),
        product({ id: 'b', stockState: 'SAFE', available: 90, lotStatus: LotStatusEnum.Stable }),
      ],
    });
    fixture.detectChanges();
    expect(text()).toContain('توريد فوري');
    expect(el().querySelectorAll('.btn-critical').length).toBe(1);
    // A healthy SKU gets neutral in/out controls, not an alarm button.
    expect(el().querySelectorAll('.btn-icon').length).toBe(2);
  });

  it('emits the product and the direction of the movement requested', () => {
    inputs({
      products: [
        product({ id: 'a', stockState: 'SAFE' }),
        product({ id: 'b', stockState: 'OUT', available: 0 }),
      ],
    });
    fixture.detectChanges();
    const emitted: Array<{ product: ProductInterface; kind: string }> = [];
    component.requestMovement.subscribe((e) => emitted.push(e));

    (el().querySelector('.btn-critical') as HTMLButtonElement).click();
    const [issue, receive] = el().querySelectorAll<HTMLButtonElement>('.btn-icon');
    issue.click();
    receive.click();

    expect(emitted.map((e) => `${e.product.id}:${e.kind}`)).toEqual(['b:receive', 'a:issue', 'a:receive']);
  });

  it('surfaces an API failure instead of an empty warehouse', () => {
    inputs({ products: [], error: 'تعذّر الوصول إلى خدمة المخزون.' });
    fixture.detectChanges();
    expect(el().querySelector('.table-error')).not.toBeNull();
    expect(text()).toContain('تعذّر الوصول إلى خدمة المخزون.');
    expect(text()).toContain('راجع رسالة الخطأ أعلاه');
    expect(text()).not.toContain('لا توجد مستحضرات تطابق');
  });

  it('keeps the empty state for a genuinely empty result set', () => {
    inputs({ products: [], totalItems: 0, totalPages: 1 });
    fixture.detectChanges();
    const empty = el().querySelector('.empty-state');
    expect(empty).not.toBeNull();
    expect(empty?.textContent).toContain('لا توجد مستحضرات تطابق معايير البحث الحالية');
    expect(component.rangeStart()).toBe(0);
  });

  it('hides the empty state while a refresh is in flight', () => {
    inputs({ products: [], loading: true });
    fixture.detectChanges();
    expect(el().querySelector('.empty-state')).toBeNull();
    expect(text()).toContain('جارٍ تحديث الجدول من الخادم');
  });

  it('emits paging and page-size requests without touching them locally', () => {
    inputs();
    fixture.detectChanges();
    const pages: number[] = [];
    const sizes: number[] = [];
    let selectAll = 0;
    const picked: string[] = [];
    component.pageChanged.subscribe((p) => pages.push(p));
    component.pageSizeChanged.subscribe((s) => sizes.push(s));
    component.toggleSelectAll.subscribe(() => (selectAll += 1));
    component.toggleSelectItem.subscribe((id) => picked.push(id));

    const [prev, next] = el().querySelectorAll<HTMLButtonElement>('.nav-page-btn');
    expect(prev.disabled).toBe(true);
    next.click();
    expect(pages).toEqual([2]);

    const select = el().querySelector('#pageSizeSelect') as HTMLSelectElement;
    select.value = '50';
    select.dispatchEvent(new Event('change'));
    expect(sizes).toEqual([50]);

    (el().querySelector('thead input[type=checkbox]') as HTMLInputElement).click();
    (el().querySelector('tbody input[type=checkbox]') as HTMLInputElement).click();
    expect(selectAll).toBe(1);
    expect(picked).toEqual(['i-1']);
  });

  it('reflects selection state passed in from the store', () => {
    inputs({ selectedIds: new Set(['i-1']), isAllSelected: true });
    fixture.detectChanges();
    expect(component.isSelected('i-1')).toBe(true);
    expect(component.isSelected('other')).toBe(false);
    expect(
      (el().querySelector('thead input[type=checkbox]') as HTMLInputElement).checked,
    ).toBe(true);
  });
});
