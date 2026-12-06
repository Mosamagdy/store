import { ComponentFixture, TestBed } from '@angular/core/testing';
import { InventoryFiltersComponent } from './inventory-filters.component';
import { InventoryQuery } from '../../../../models/interfaces/inventory.interface';
import { CategoryOption } from '../../data-access/inventory.service';

describe('InventoryFiltersComponent', () => {
  let component: InventoryFiltersComponent;
  let fixture: ComponentFixture<InventoryFiltersComponent>;

  const query: InventoryQuery = { search: '', category: 'all', state: 'all' };
  const categories: CategoryOption[] = [
    { slug: 'serums', nameAr: 'سيرومات' },
    { slug: 'supplements', nameAr: 'مكملات غذائية' },
  ];

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [InventoryFiltersComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(InventoryFiltersComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('query', query);
    fixture.componentRef.setInput('categories', categories);
    fixture.detectChanges();
  });

  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;

  it('renders a filter bar bound to the server query', () => {
    expect(component).toBeTruthy();
    expect(el().querySelector('.filter-search-input')).toBeTruthy();
  });

  it('emits searchChanged on input', () => {
    const emitted: string[] = [];
    component.searchChanged.subscribe((val) => emitted.push(val));

    const input = el().querySelector('.filter-search-input') as HTMLInputElement;
    input.value = 'إكسير';
    input.dispatchEvent(new Event('input'));

    expect(emitted).toEqual(['إكسير']);
  });

  it('lists real categories keyed by slug, not hard-coded labels', () => {
    const select = el().querySelector('[aria-label="تصفية حسب التصنيف"]') as HTMLSelectElement;
    const optionValues = Array.from(select.options).map((o) => o.value);
    // Regression: the previous bar listed invented Arabic category names as
    // values, so the chosen facet never matched anything on the server.
    expect(optionValues).toEqual(['all', 'serums', 'supplements']);
    expect(select.value).toBe('all');
  });

  it('emits the chosen category slug', () => {
    const emitted: string[] = [];
    component.categoryChanged.subscribe((v) => emitted.push(v));
    const select = el().querySelector('[aria-label="تصفية حسب التصنيف"]') as HTMLSelectElement;
    select.value = 'serums';
    select.dispatchEvent(new Event('change'));
    expect(emitted).toEqual(['serums']);
  });

  it('offers exactly the five stock states the API derives, plus "all"', () => {
    const select = el().querySelector('[aria-label="تصفية حسب حالة المخزون"]') as HTMLSelectElement;
    expect(Array.from(select.options).map((o) => o.value)).toEqual(['all', 'SAFE', 'LOW', 'CRITICAL', 'OUT', 'DRAFT']);
  });

  it('emits the chosen stock state', () => {
    const emitted: string[] = [];
    component.stateChanged.subscribe((v) => emitted.push(v));
    const select = el().querySelector('[aria-label="تصفية حسب حالة المخزون"]') as HTMLSelectElement;
    select.value = 'LOW';
    select.dispatchEvent(new Event('change'));
    expect(emitted).toEqual(['LOW']);
  });

  it('only offers sort columns the backend whitelist resolves', () => {
    const select = el().querySelector('#inventorySortSelect') as HTMLSelectElement;
    expect(Array.from(select.options).map((o) => o.value)).toEqual(['availableStock', 'totalStock', 'sku', 'nameEn']);
    expect(select.value).toBe('availableStock');
  });

  it('emits the sort column when it changes', () => {
    const emitted: string[] = [];
    component.sortChanged.subscribe((v) => emitted.push(v));
    const select = el().querySelector('#inventorySortSelect') as HTMLSelectElement;
    select.value = 'totalStock';
    select.dispatchEvent(new Event('change'));
    expect(emitted).toEqual(['totalStock']);
  });

  it('reflects the sort direction from the store and asks to toggle it', () => {
    const btn = el().querySelector('.btn-sort-direction') as HTMLButtonElement;
    expect(btn.textContent?.trim()).toBe('▲');

    let toggles = 0;
    component.orderToggled.subscribe(() => toggles++);
    btn.click();
    expect(toggles).toBe(1);

    // The arrow is a read-only mirror of the store: the parent owns the change.
    fixture.componentRef.setInput('order', 'desc');
    fixture.detectChanges();
    expect(el().querySelector('.btn-sort-direction')?.textContent?.trim()).toBe('▼');
  });

  it('shows the current search text back to the user', () => {
    fixture.componentRef.setInput('query', { ...query, search: 'vitamin' });
    fixture.detectChanges();
    expect((el().querySelector('.filter-search-input') as HTMLInputElement).value).toBe('vitamin');
  });

  it('emits reset without inventing any local clearing logic', () => {
    let resets = 0;
    component.reset.subscribe(() => resets++);
    (el().querySelector('.btn-reset-filters') as HTMLButtonElement).click();
    expect(resets).toBe(1);
  });

  it('exposes no facet the API cannot serve', () => {
    // The old bar had a warehouse-location selector fed from a static list;
    // there is no location field on the inventory endpoint, so it is gone.
    expect(el().querySelector('[aria-label="تصفية حسب الموقع"]')).toBeNull();
    expect(el().querySelectorAll('.filter-select')).toHaveLength(3); // category, state, sort
  });
});
