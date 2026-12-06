import { ChangeDetectionStrategy, Component, input, output, signal } from '@angular/core';
import { ProductInterface } from '../../../../models/interfaces/product.interface';
import { MovementKind, StockMovementDto } from '../../../../models/interfaces/inventory.interface';
import { FormsModule } from '@angular/forms';

@Component({
  selector: 'app-stock-movement-dialog',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './stock-movement-dialog.component.html',
  styleUrl: './stock-movement-dialog.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StockMovementDialogComponent {
  readonly isOpen = input.required<boolean>();
  readonly product = input<ProductInterface | null>(null);
  readonly initialKind = input<MovementKind>('receive');

  readonly close = output<void>();
  readonly submitMovement = output<StockMovementDto>();

  readonly quantity = signal<number>(1);
  readonly reason = signal<string>('تسوية دورية معملية');
  readonly kind = signal<MovementKind>('receive');
  readonly errorMessage = signal<string>('');

  ngOnChanges(): void {
    this.kind.set(this.initialKind());
    this.errorMessage.set('');
  }

  onConfirm(): void {
    const prod = this.product();
    if (!prod) return;

    if (this.quantity() < 1) {
      this.errorMessage.set('الكمية يجب أن تكون 1 على الأقل.');
      return;
    }

    if (this.reason().trim().length < 3) {
      this.errorMessage.set('يرجى كتابة سبب الحركة (3 أحرف على الأقل).');
      return;
    }

    this.submitMovement.emit({
      itemId: prod.id,
      kind: this.kind(),
      quantity: this.quantity(),
      reason: this.reason().trim(),
    });
  }
}
