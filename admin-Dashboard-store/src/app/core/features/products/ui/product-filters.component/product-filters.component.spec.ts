import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ProductFiltersComponent, CategoryChoice } from './product-filters.component';
import { CatalogFilterQuery } from '../../../../models/interfaces/product.interface';

const query: CatalogFilterQuery = {
  search: '',
  categoryId: 'all',
  status: 'all',
  stockState: 'all',
};

const categories: CategoryChoice[] = [
  { id: 'c-1', name: 'العناية بالبشرة' },
  { id: 'c-2', name: 'مطهرات' },
];

describe('ProductFiltersComponent', () => {
  let fixture: ComponentFixture<ProductFiltersComponent>;
  let component: ProductFiltersComponent;

  const el = () => fixture.nativeElement as HTMLElement;
  const byLabel = (label: string) =>
    el().querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`);

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [ProductFiltersComponent] });
    fixture = TestBed.createComponent(ProductFiltersComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('query', query);
    fixture.componentRef.setInput('categories', categories);
    fixture.componentRef.setInput('sortOptions', [
      { key: 'newest', label: 'الأحدث إضافة' },
      { key: 'price-asc', label: 'السعر: من الأقل للأعلى' },
    ]);
    fixture.componentRef.setInput('sortKey', 'newest');
  });

  function selectValue(select: HTMLSelectElement | null | undefined, value: string): void {
    if (!select) throw new Error('select not rendered');
    select.value = value;
    select.dispatchEvent(new Event('change'));
  }

  it('reflects the query state it was given instead of keeping its own copy', () => {
    fixture.detectChanges();
    expect(byLabel('تصفية حسب التصنيف')?.value).toBe('all');
    expect(el().querySelector<HTMLInputElement>('.filter-search-input')?.value).toBe('');

    fixture.componentRef.setInput('query', { ...query, categoryId: 'c-2', status: 'LIVE' });
    fixture.detectChanges();
    expect(byLabel('تصفية حسب التصنيف')?.value).toBe('c-2');
    expect(byLabel('تصفية حسب حالة النشر')?.value).toBe('LIVE');
  });

  it('offers the categories the API returned, valued by id', () => {
    fixture.detectChanges();
    const options = byLabel('تصفية حسب التصنيف')?.options;
    expect(options?.length).toBe(3); // "كل الفئات" + 2 real ones
    expect(options?.[1].value).toBe('c-1');
    expect(options?.[1].text).toContain('العناية بالبشرة');
  });

  it('offers only the publish statuses the backend enum accepts', () => {
    expect(component.statusOptions.map((o) => o.value)).toEqual([
      'LIVE',
      'DRAFT',
      'SCHEDULED',
      'ARCHIVED',
    ]);
  });

  it('offers only the stock states `?stockState=` can resolve', () => {
    // The old bar had "أيام تغطية" and price-range facets that no parameter backs,
    // so choosing them silently returned the unfiltered page.
    expect(component.stockOptions.map((o) => o.value)).toEqual(['in', 'low', 'out']);
    fixture.detectChanges();
    expect(el().textContent).not.toContain('نطاق السعر');
  });

  it('emits the raw control value for every facet so the store owns the state', () => {
    fixture.detectChanges();
    const emitted: Record<string, unknown> = {};
    component.searchChanged.subscribe((v) => (emitted['search'] = v));
    component.categoryChanged.subscribe((v) => (emitted['category'] = v));
    component.statusChanged.subscribe((v) => (emitted['status'] = v));
    component.stockStateChanged.subscribe((v) => (emitted['stock'] = v));
    component.sortChanged.subscribe((v) => (emitted['sort'] = v));

    const input = el().querySelector<HTMLInputElement>('.filter-search-input')!;
    input.value = 'ELX';
    input.dispatchEvent(new Event('input'));

    selectValue(byLabel('تصفية حسب التصنيف'), 'c-1');
    selectValue(byLabel('تصفية حسب حالة النشر'), 'ARCHIVED');
    selectValue(byLabel('تصفية حسب حالة المخزون'), 'low');
    selectValue(byLabel('ترتيب النتائج'), 'price-asc');

    expect(emitted).toEqual({
      search: 'ELX',
      category: 'c-1',
      status: 'ARCHIVED',
      stock: 'low',
      sort: 'price-asc',
    });
  });

  it('exposes reset as an event rather than clearing filters itself', () => {
    fixture.detectChanges();
    let resets = 0;
    component.reset.subscribe(() => (resets += 1));
    (el().querySelector('.btn-reset') as HTMLButtonElement).click();
    expect(resets).toBe(1);
  });

  it('labels search as a SKU/name/brand search, which is what `q` matches', () => {
    fixture.detectChanges();
    const placeholder = el().querySelector<HTMLInputElement>('.filter-search-input')?.placeholder;
    expect(placeholder).toContain('SKU');
    expect(placeholder).toContain('العلامة التجارية');
  });
});
