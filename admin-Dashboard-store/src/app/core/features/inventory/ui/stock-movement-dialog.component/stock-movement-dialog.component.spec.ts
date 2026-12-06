import { ComponentFixture, TestBed } from '@angular/core/testing';
import { StockMovementDialogComponent } from './stock-movement-dialog.component';
import { ProductInterface } from '../../../../models/interfaces/product.interface';
import { StockMovementDto } from '../../../../models/interfaces/inventory.interface';
import { LotStatusEnum } from '../../../../models/enums/lot-status.enum';

/** Test input: one mapped `GET /admin/inventory` row, the dialog's subject. */
const product: ProductInterface = {
  id: 'p1',
  name: 'سيروم مهدئ',
  subtitle: 'Soothing Elixir',
  sku: 'ELX-001',
  slug: 'soothing-elixir',
  category: 'العناية',
  categorySlug: 'skincare',
  onHand: 40,
  reserved: 5,
  available: 35,
  safetyStock: 10,
  priceEgp: 250,
  publishStatus: 'live',
  stockState: 'SAFE',
  lotStatus: LotStatusEnum.Stable,
  statusLabel: 'متوفر',
  lastMovement: null,
  tone: 'stone',
};

describe('StockMovementDialogComponent', () => {
  let fixture: ComponentFixture<StockMovementDialogComponent>;
  let component: StockMovementDialogComponent;

  const el = () => fixture.nativeElement as HTMLElement;
  const text = () => el().textContent ?? '';

  function open(kind: 'issue' | 'receive' = 'receive', prod: ProductInterface | null = product): void {
    fixture.componentRef.setInput('isOpen', true);
    fixture.componentRef.setInput('product', prod);
    fixture.componentRef.setInput('initialKind', kind);
    fixture.detectChanges();
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [StockMovementDialogComponent] });
    fixture = TestBed.createComponent(StockMovementDialogComponent);
    component = fixture.componentInstance;
  });

  it('renders nothing while it is closed', () => {
    fixture.componentRef.setInput('isOpen', false);
    fixture.componentRef.setInput('product', product);
    fixture.detectChanges();
    expect(el().querySelector('.dialog-content')).toBeNull();
  });

  it('renders nothing when open without a target product', () => {
    open('receive', null);
    expect(el().querySelector('.dialog-content')).toBeNull();
  });

  it('names the real balance it is about to change', () => {
    open();
    expect(text()).toContain('تسوية وتعديل رصيد المخزون');
    expect(text()).toContain('سيروم مهدئ');
    // `onHand` is the physical count from the API, not a locally adjusted figure.
    expect(text()).toContain('SKU: ELX-001 · الرصيد الحالي: 40 عبوة');
  });

  it('starts in the movement direction the caller asked for', () => {
    open('issue');
    expect(component.kind()).toBe('issue');
    open('receive');
    expect(component.kind()).toBe('receive');
  });

  it('emits a movement dto keyed by the product id, never by name', () => {
    open();
    const emitted: StockMovementDto[] = [];
    component.submitMovement.subscribe((dto) => emitted.push(dto));

    component.quantity.set(7);
    component.reason.set('  فحص جودة  ');
    (el().querySelector('.btn-submit') as HTMLButtonElement).click();

    expect(emitted).toEqual([
      { itemId: 'p1', kind: 'receive', quantity: 7, reason: 'فحص جودة' },
    ]);
  });

  it('keeps the signed direction out of the dialog: the store derives it', () => {
    // The component emits `kind`; `InventoryService` turns it into +delta/-delta,
    // so the arithmetic lives in one place.
    open('issue');
    const emitted: StockMovementDto[] = [];
    component.submitMovement.subscribe((dto) => emitted.push(dto));
    (el().querySelector('.btn-submit') as HTMLButtonElement).click();
    expect(emitted[0].kind).toBe('issue');
    expect(emitted[0]).not.toHaveProperty('delta');
  });

  it('refuses a zero or negative quantity instead of sending it', () => {
    open();
    let submissions = 0;
    component.submitMovement.subscribe(() => (submissions += 1));
    component.quantity.set(0);
    (el().querySelector('.btn-submit') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(submissions).toBe(0);
    expect(text()).toContain('الكمية يجب أن تكون 1 على الأقل');
  });

  it('requires a documented reason, because the ledger is an audit trail', () => {
    open();
    let submissions = 0;
    component.submitMovement.subscribe(() => (submissions += 1));
    component.reason.set('  ');
    (el().querySelector('.btn-submit') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(submissions).toBe(0);
    expect(text()).toContain('يرجى كتابة سبب الحركة');
  });

  it('clears a previous validation message when the target changes', () => {
    open();
    component.quantity.set(0);
    (el().querySelector('.btn-submit') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(el().querySelector('.alert-box-danger')).not.toBeNull();

    // A different product means a different movement: the stale complaint about
    // the previous one must not follow it across.
    fixture.componentRef.setInput('product', { ...product, id: 'p2', sku: 'ELX-002' });
    fixture.detectChanges();
    expect(component.errorMessage()).toBe('');
    expect(el().querySelector('.alert-box-danger')).toBeNull();
    expect(text()).toContain('ELX-002');
  });

  it('emits close from the backdrop, the cross and the cancel button', () => {
    open();
    let closes = 0;
    component.close.subscribe(() => (closes += 1));
    (el().querySelector('.btn-cancel') as HTMLButtonElement).click();
    (el().querySelector('.btn-close') as HTMLButtonElement).click();
    (el().querySelector('.dialog-backdrop') as HTMLDivElement).click();
    expect(closes).toBe(3);
  });

  it('does not emit a confirm for a product that is not selected', () => {
    open('receive', null);
    let submissions = 0;
    component.submitMovement.subscribe(() => (submissions += 1));
    component.onConfirm();
    expect(submissions).toBe(0);
  });
});
