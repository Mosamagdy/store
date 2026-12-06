import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TopProductsComponent } from './top-products.component';
import { TopProductRow } from '../../data-access/dashboard.service';

function row(partial: Partial<TopProductRow> = {}): TopProductRow {
  return {
    productId: 'p1',
    sku: 'SR-020',
    nameEn: 'Renewal Elixir',
    quantitySold: 12,
    revenueCents: 1575000,
    ...partial,
  } as TopProductRow;
}

describe('TopProductsComponent', () => {
  let fixture: ComponentFixture<TopProductsComponent>;
  let component: TopProductsComponent;
  let el: HTMLElement;

  function render(
    inputs: Partial<{ products: TopProductRow[] | null; loading: boolean; error: string | null }> = {},
  ): void {
    fixture = TestBed.createComponent(TopProductsComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('products', inputs.products ?? null);
    fixture.componentRef.setInput('loading', inputs.loading ?? false);
    fixture.componentRef.setInput('error', inputs.error ?? null);
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }

  beforeEach(() =>
    TestBed.configureTestingModule({
      imports: [TopProductsComponent],
      providers: [provideRouter([])],
    }),
  );

  it('waits out loud instead of filling the list with something', () => {
    render({ loading: true });
    expect(el.querySelector('[role="status"]')).not.toBeNull();
    expect(el.querySelector('.tp-item')).toBeNull();
  });

  it('shows the server error rather than an empty ranking', () => {
    render({ error: 'تعذّر الوصول إلى قاعدة البيانات' });
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('تعذّر الوصول');
    expect(el.querySelector('.tp-item')).toBeNull();
  });

  it('keeps the ranking the server sorted', () => {
    render({
      products: [
        row({ sku: 'A-1', nameEn: 'Second', quantitySold: 12 }),
        row({ sku: 'B-2', nameEn: 'First', quantitySold: 40 }),
      ],
    });
    // Rows are not re-sorted in the browser: rank is the API's `ORDER BY`.
    expect(el.querySelectorAll('.tp-item')).toHaveLength(2);
    expect(el.querySelectorAll('.tp-sku')[0].textContent?.trim()).toBe('A-1');
    expect(el.querySelectorAll('.tp-rank')[1].textContent?.trim()).toBe('2');
  });

  it('divides piastres into pounds once, on the way to the screen', () => {
    render({ products: [row()] });
    expect(component.egp(1575000)).toBe(15750);
    expect(component.egp(1050)).toBe(11);
    expect(el.querySelector('.tp-revenue')?.textContent).toContain('15,750');
  });

  it('shows units as units, never as a percentage invented here', () => {
    render({ products: [row()] });
    expect(el.querySelector('.tp-units')?.textContent?.trim()).toBe('12 وحدة');
    expect(el.querySelector('.tp-item')?.textContent).not.toContain('%');
  });

  it('deep-links a name to the catalogue filtered by its own SKU', () => {
    render({ products: [row({ sku: 'ZZ-9' })] });
    const href = el.querySelector('.tp-name')?.getAttribute('href') ?? '';
    expect(href).toContain('/products');
    expect(href).toContain('q=ZZ-9');
  });

  it('names a genuine zero-sales window as such', () => {
    render({ products: [] });
    expect(el.querySelector('.tp-state')?.textContent).toContain('لا توجد مبيعات مسجلة');
  });

  it('never renders a row it did not receive', () => {
    render({ products: null });
    expect(el.querySelector('.tp-item')).toBeNull();
    expect(el.querySelector('.tp-state')?.textContent).toContain('لا توجد مبيعات مسجلة');
  });
});
