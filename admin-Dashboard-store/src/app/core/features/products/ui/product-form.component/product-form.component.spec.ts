import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ProductFormComponent } from './product-form.component';

describe('ProductFormComponent', () => {
  let fixture: ComponentFixture<ProductFormComponent>;
  let component: ProductFormComponent;
  let el: HTMLElement;
  let httpMock: HttpTestingController;

  /**
   * Opens the dialog. The form pulls its category list on init, so the request
   * is answered from the mock backend: leaving it in the air made the spec hit
   * the real `fetch` and fail the whole run with an unhandled HttpErrorResponse.
   */
  function open(isOpen: boolean): void {
    fixture = TestBed.createComponent(ProductFormComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('isOpen', isOpen);
    fixture.detectChanges();
    httpMock
      .match((r) => r.url.endsWith('/categories'))
      .forEach((req) => req.flush({ data: [] }));
    el = fixture.nativeElement as HTMLElement;
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ProductFormComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it('renders no dialog at all while it is closed', () => {
    open(false);
    expect(el.querySelector('[role="dialog"]')).toBeNull();
    expect(el.querySelector('.dialog-backdrop')).toBeNull();
  });

  it('renders the form once it is opened', () => {
    open(true);
    // The editor is a modal: role/aria-modal are what a keyboard and a screen
    // reader rely on, so they are asserted rather than a styling class.
    const dialog = el.querySelector('[role="dialog"]');
    expect(dialog).not.toBeNull();
    expect(dialog?.getAttribute('aria-modal')).toBe('true');
    expect(el.querySelector('.dialog-title')?.textContent).toContain('إضافة صنف جديد');
  });

  it('asks for the category list once, not once per change detection', () => {
    open(true);
    fixture.detectChanges();
    fixture.detectChanges();
    // A reopened editor used to re-request the same list on every open.
    expect(httpMock.match((r) => r.url.endsWith('/categories'))).toHaveLength(0);
  });

  it('refuses to save without a SKU and says what is missing', () => {
    open(true);
    component.onSave();
    fixture.detectChanges();
    expect(el.textContent).toContain('SKU');
  });

  it('emits close when the admin dismisses it', () => {
    open(true);
    let closed = false;
    component.close.subscribe(() => (closed = true));
    el.querySelector<HTMLButtonElement>('.btn-close')!.click();
    expect(closed).toBe(true);
  });
});
