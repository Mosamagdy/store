import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ProductStatsComponent } from './product-stats.component';
import { CatalogStats } from '../../../../models/interfaces/product.interface';

/** Response of `GET /admin/products/stats` — counts aggregated in SQL over the
 * whole catalogue, never over the rows the browser holds. */
const stats: CatalogStats = {
  totalCount: 22,
  liveCount: 18,
  draftCount: 2,
  scheduledCount: 1,
  archivedCount: 1,
  alertCount: 5,
  marketValueCents: 20636500,
};

describe('ProductStatsComponent', () => {
  let fixture: ComponentFixture<ProductStatsComponent>;
  let component: ProductStatsComponent;

  const text = () => (fixture.nativeElement as HTMLElement).textContent ?? '';

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [ProductStatsComponent] });
    fixture = TestBed.createComponent(ProductStatsComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('stats', stats);
    fixture.componentRef.setInput('loading', false);
  });

  it('renders the counts the API computed', () => {
    fixture.detectChanges();
    expect(text()).toContain('إجمالي المستحضرات');
    expect(text()).toContain('22');
    expect(text()).toContain('18 نشط · 2 مسودة · 1 مؤرشف');
    expect(text()).toContain('تنبيهات المخزون');
  });

  it('divides integer piastres into EGP for display only', () => {
    expect(component.marketValueEgp()).toBe(206365);
    fixture.detectChanges();
    expect(text()).toContain('206,365');
  });

  it('never claims a margin or an average cost the schema cannot produce', () => {
    // These two cards were deleted in the audit: `Product` has no cost column, so
    // "profit margin" and "average piece cost" were invented figures.
    fixture.detectChanges();
    expect(text()).not.toContain('هامش الربح');
    expect(text()).not.toContain('متوسط تكلفة');
  });

  it('says the cards are computing while `/stats` is still in flight', () => {
    fixture.componentRef.setInput('stats', null);
    fixture.componentRef.setInput('loading', true);
    fixture.detectChanges();
    expect(text()).toContain('جارٍ حساب مؤشرات الكتالوج في الخادم');
    expect(text()).not.toContain('تعذّر تحميل');
  });

  it('reports a failure instead of painting zeroes as a real reading', () => {
    fixture.componentRef.setInput('stats', null);
    fixture.componentRef.setInput('loading', false);
    fixture.detectChanges();
    expect(text()).toContain('تعذّر تحميل مؤشرات الكتالوج من الخادم');
    expect(text()).not.toContain('إجمالي المستحضرات');
  });

  it('renders genuine zeros for an empty catalogue', () => {
    fixture.componentRef.setInput('stats', {
      totalCount: 0, liveCount: 0, draftCount: 0, scheduledCount: 0,
      archivedCount: 0, alertCount: 0, marketValueCents: 0,
    });
    fixture.detectChanges();
    expect(component.notReady()).toBe(false);
    expect(component.marketValueEgp()).toBe(0);
    expect(text()).toContain('إجمالي المستحضرات');
  });
});
