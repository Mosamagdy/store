import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { QuickActionsComponent } from './quick-actions.component';

describe('QuickActionsComponent', () => {
  let fixture: ComponentFixture<QuickActionsComponent>;
  let el: HTMLElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [QuickActionsComponent],
      providers: [provideRouter([])],
    }).compileComponents();
    fixture = TestBed.createComponent(QuickActionsComponent);
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  });

  it('offers one action per real destination', () => {
    const links = Array.from(el.querySelectorAll<HTMLAnchorElement>('.qa-btn')).map((a) => ({
      label: a.textContent?.trim(),
      href: a.getAttribute('href'),
    }));
    expect(links).toHaveLength(3);
    // Every tile has to land on a route the app actually declares.
    expect(links.map((l) => l.href)).toEqual(['/inventory', '/products', '/reports']);
  });

  it('spells the stock action the way the ledger calls it', () => {
    // It used to read "حركة دفعة" — a batch, which is not a thing in this schema.
    expect(el.textContent).toContain('تسجيل حركة مخزون');
    expect(el.textContent).not.toContain('دفعة');
  });

  it('invents no counters on the shortcuts', () => {
    expect(el.querySelector('.qa-badge')).toBeNull();
    expect(el.textContent).not.toMatch(/\d/);
  });
});
