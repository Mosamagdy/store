import { ComponentFixture, TestBed } from '@angular/core/testing';
import { OrderStatusWidgetComponent } from './order-status-widget.component';

describe('OrderStatusWidgetComponent', () => {
  let fixture: ComponentFixture<OrderStatusWidgetComponent>;
  let el: HTMLElement;

  function render(counts: Record<string, number> | null, loading = false, error: string | null = null): void {
    fixture = TestBed.createComponent(OrderStatusWidgetComponent);
    fixture.componentRef.setInput('counts', counts);
    fixture.componentRef.setInput('loading', loading);
    fixture.componentRef.setInput('error', error);
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }

  beforeEach(() => TestBed.configureTestingModule({ imports: [OrderStatusWidgetComponent] }));

  it('renders a loading state instead of zeros', () => {
    render(null, true);
    expect(el.querySelector('.osw-list')).toBeNull();
    expect(el.querySelector('[role="status"]')?.textContent).toContain('جارٍ تجميع');
  });

  it('renders the error the API reported', () => {
    render(null, false, 'تعذّر تحميل الحالات');
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('تعذّر تحميل الحالات');
  });

  it('lists all six statuses of the enum, zero included, in pipeline order', () => {
    render({ PREPARING: 3 });
    const rows = Array.from(el.querySelectorAll('.osw-item'));
    expect(rows).toHaveLength(6);
    expect(rows.map((r) => r.getAttribute('data-tone'))).toEqual([
      'low',
      'low',
      'stable',
      'stable',
      'critical',
      'critical',
    ]);
    expect(rows[1].querySelector('.osw-count')?.textContent).toBe('3');
    expect(rows[0].querySelector('.osw-count')?.textContent).toBe('0');
  });

  it('totals what it was given, and names statuses in Arabic', () => {
    render({ AWAITING_PAYMENT: 2, PREPARING: 3, DELIVERED: 10 });
    expect(el.querySelector('.osw-total')?.textContent?.trim()).toBe('15 طلب في الفترة');
    expect(el.textContent).toContain('في انتظار الدفع');
    expect(el.textContent).not.toContain('AWAITING_PAYMENT');
  });

  it('never invents a count when nothing was loaded', () => {
    render(null);
    expect(el.querySelector('.osw-total')).toBeNull();
    expect(el.querySelector('.osw-list')).toBeNull();
    expect(el.textContent).toContain('لم تُحمّل بيانات الطلبات');
  });
});
