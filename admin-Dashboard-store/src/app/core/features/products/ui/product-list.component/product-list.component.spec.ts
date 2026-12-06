import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ProductListComponent } from './product-list.component';
import { ProductInterface } from '../../../../models/interfaces/product.interface';
import { LotStatusEnum } from '../../../../models/enums/lot-status.enum';

/** Test input mirroring a mapped `GET /admin/products` row. The component takes
 * one server page and never filters, sorts or slices it. */
function product(over: Partial<ProductInterface> = {}): ProductInterface {
  return {
    id: 'p-001',
    name: 'سيروم مهدئ',
    subtitle: 'Soothing Serum',
    sku: 'ELX-SER-003',
    slug: 'soothing-serum',
    category: 'العناية بالبشرة',
    categorySlug: 'skincare',
    onHand: 12,
    reserved: 2,
    available: 10,
    safetyStock: 10,
    priceEgp: 300,
    originalPriceEgp: 350,
    discountPercent: 14,
    publishStatus: 'live',
    stockState: 'SAFE',
    lotStatus: LotStatusEnum.Stable,
    statusLabel: 'متوفر',
    lastMovement: { at: '2026-10-05T08:00:00.000Z', reasonCode: 'ORDER_DISPATCH', quantityDelta: -2, stockAfter: 10 },
    tone: 'sand',
    ...over,
  };
}

describe('ProductListComponent', () => {
  let fixture: ComponentFixture<ProductListComponent>;
  let component: ProductListComponent;

  const html = () => fixture.nativeElement as HTMLElement;
  const text = () => html().textContent ?? '';

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [ProductListComponent] });
    fixture = TestBed.createComponent(ProductListComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('products', [product()]);
    fixture.componentRef.setInput('totalItems', 47);
    fixture.componentRef.setInput('currentPage', 1);
    fixture.componentRef.setInput('totalPages', 3);
    fixture.componentRef.setInput('pageSize', 20);
    fixture.componentRef.setInput('selectedIds', new Set<string>());
    fixture.componentRef.setInput('isAllSelected', false);
    fixture.componentRef.setInput('error', null);
    fixture.componentRef.setInput('loading', false);
  });

  function rows(): NodeListOf<HTMLTableRowElement> {
    return html().querySelectorAll('tbody tr');
  }

  it('renders one row per product on the server page it was given', () => {
    fixture.detectChanges();
    expect(rows().length).toBe(1);
    expect(text()).toContain('سيروم مهدئ');
    expect(text()).toContain('ELX-SER-003');
    expect(text()).toContain('soothing-serum');
    expect(text()).toContain('منشور');
    expect(text()).toContain('متوفر');
  });

  it('never paints columns the API cannot supply', () => {
    fixture.detectChanges();
    // Lot codes, expiry dates, barcodes and "days supply" have no column in this
    // schema; showing them was the fake-data finding this rewrite removed.
    expect(text()).not.toContain('LOT-');
    expect(text()).not.toContain('باركود');
    expect(text()).not.toContain('تاريخ الصلاحية');
    expect(text()).not.toContain('أيام تغطية');
  });

  it('describes the window from meta.total, not from the rows on screen', () => {
    // Regression: the footer used to read "20 من إجمالي 20" because the total was
    // the filtered array length, so page 2 looked like it did not exist.
    fixture.detectChanges();
    expect(component.rangeStart()).toBe(1);
    expect(component.rangeEnd()).toBe(20);
    expect(text()).toContain('1–20');
    expect(text()).toContain('47');
  });

  it('computes the range for a later page', () => {
    fixture.componentRef.setInput('currentPage', 3);
    fixture.detectChanges();
    expect(component.rangeStart()).toBe(41);
    expect(component.rangeEnd()).toBe(47); // clamped to the real total
  });

  it('reports an empty result set as zero rather than a phantom range', () => {
    fixture.componentRef.setInput('products', []);
    fixture.componentRef.setInput('totalItems', 0);
    fixture.componentRef.setInput('currentPage', 1);
    fixture.componentRef.setInput('totalPages', 1);
    fixture.detectChanges();
    expect(component.rangeStart()).toBe(0);
    expect(component.rangeEnd()).toBe(0);
    expect(text()).toContain('لا توجد أصناف تطابق معايير البحث الحالية');
  });

  it('renders the last movement from the ledger row', () => {
    fixture.detectChanges();
    expect(component.movementText(product())).toBe('صرف مع الطلب -2 · الرصيد 10');
    expect(text()).toContain('صرف مع الطلب -2 · الرصيد 10');
  });

  it('admits when a SKU has no movement history', () => {
    const none = product({ lastMovement: null });
    fixture.componentRef.setInput('products', [none]);
    fixture.detectChanges();
    expect(text()).toContain('لا حركة مسجلة');
  });

  it('shows the error banner instead of pretending the catalogue is empty', () => {
    fixture.componentRef.setInput('products', []);
    fixture.componentRef.setInput('error', 'تعذّر تحميل الكتالوج من الخادم.');
    fixture.detectChanges();
    const banner = html().querySelector('.table-error');
    expect(banner).not.toBeNull();
    expect(banner?.getAttribute('role')).toBe('alert');
    expect(text()).toContain('تعذّر تحميل الكتالوج من الخادم.');
    expect(text()).toContain('راجع رسالة الخطأ أعلاه');
  });

  it('suppresses the empty row while the table is refreshing', () => {
    fixture.componentRef.setInput('products', []);
    fixture.componentRef.setInput('loading', true);
    fixture.detectChanges();
    expect(rows().length).toBe(0);
    expect(text()).toContain('جارٍ تحديث الجدول من الخادم');
  });

  it('offers no archive action on a row that is already archived', () => {
    fixture.componentRef.setInput('products', [product({ publishStatus: 'archived' })]);
    fixture.detectChanges();
    expect(html().querySelectorAll('.btn-delete').length).toBe(0);
    expect(html().querySelectorAll('.btn-row-action').length).toBe(1); // edit only
  });

  it('emits the row id only when the archive button exists', () => {
    fixture.detectChanges();
    const emitted: string[] = [];
    component.deleteProduct.subscribe((id) => emitted.push(id));
    (html().querySelector('.btn-delete') as HTMLButtonElement).click();
    expect(emitted).toEqual(['p-001']);
  });

  it('emits selection changes without touching them locally', () => {
    const all: number[] = [];
    const one: string[] = [];
    component.toggleSelectAll.subscribe(() => all.push(1));
    component.toggleSelectItem.subscribe((id) => one.push(id));
    fixture.detectChanges();

    (html().querySelector('thead input[type=checkbox]') as HTMLInputElement).click();
    (html().querySelector('tbody input[type=checkbox]') as HTMLInputElement).click();
    expect(all.length).toBe(1);
    expect(one).toEqual(['p-001']);
  });

  it('emits the edited row for the editor to open', () => {
    const edited: ProductInterface[] = [];
    component.editProduct.subscribe((p) => edited.push(p));
    fixture.detectChanges();
    (html().querySelector('.btn-row-action') as HTMLButtonElement).click();
    expect(edited.length).toBe(1);
    expect(edited[0].id).toBe('p-001');
  });

  it('asks for pages and page sizes instead of moving a local slice', () => {
    const pages: number[] = [];
    const sizes: number[] = [];
    component.pageChanged.subscribe((p) => pages.push(p));
    component.pageSizeChanged.subscribe((s) => sizes.push(s));
    fixture.detectChanges();

    const [prev, next] = html().querySelectorAll<HTMLButtonElement>('.btn-page');
    expect(prev.disabled).toBe(true); // page 1: no previous
    expect(next.disabled).toBe(false);
    next.click();
    expect(pages).toEqual([2]);

    const select = html().querySelector('#catalogPageSize') as HTMLSelectElement;
    select.value = '50';
    select.dispatchEvent(new Event('change'));
    expect(sizes).toEqual([50]);
  });

  it('disables the next button on the last page', () => {
    fixture.componentRef.setInput('currentPage', 3);
    fixture.detectChanges();
    const [, next] = html().querySelectorAll<HTMLButtonElement>('.btn-page');
    expect(next.disabled).toBe(true);
  });

  it('marks a selected row so the checkbox state is visible', () => {
    fixture.componentRef.setInput('selectedIds', new Set(['p-001']));
    fixture.detectChanges();
    expect(component.isSelected('p-001')).toBe(true);
    expect(html().querySelector('tbody tr')?.classList.contains('row-selected')).toBe(true);
  });
});
