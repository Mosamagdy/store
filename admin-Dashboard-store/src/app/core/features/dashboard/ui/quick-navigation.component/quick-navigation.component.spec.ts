import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { QuickNavigationComponent } from './quick-navigation.component';
import { routes } from '../../../../../app.routes';

describe('QuickNavigationComponent', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({
      imports: [QuickNavigationComponent],
      providers: [provideRouter(routes)],
    }),
  );

  function render(): { component: QuickNavigationComponent; el: HTMLElement } {
    const fixture = TestBed.createComponent(QuickNavigationComponent);
    fixture.detectChanges();
    return { component: fixture.componentInstance, el: fixture.nativeElement as HTMLElement };
  }

  /** The child paths the authenticated layout actually resolves. */
  const declaredPaths = (): string[] => {
    const shell = routes.find((r) => r.path === '');
    return (shell?.children ?? []).map((child) => `/${child.path}`);
  };

  it('renders a tile per entry, through the router', () => {
    const { component, el } = render();
    const anchors = el.querySelectorAll('a.quick-nav__item');
    expect(anchors).toHaveLength(component.navItems.length);
    // `href` without the router would reload the app; routerLink is what sets href.
    expect(anchors[0].getAttribute('href')).toBe('/orders');
  });

  it('links only to routes the application declares', () => {
    const { component } = render();
    const known = declaredPaths();
    for (const item of component.navItems) {
      expect(known).toContain(item.route);
    }
  });

  it('never offers the dead content-management entry the sidebar used to carry', () => {
    const { component } = render();
    expect(component.navItems.map((i) => i.route)).not.toContain('/content');
  });

  it('keeps tile wording inside what the schema can back', () => {
    // There is no Lot/Batch table, so no tile may promise batch management.
    const { el } = render();
    expect(el.textContent).not.toContain('الدفعات');
  });
});
