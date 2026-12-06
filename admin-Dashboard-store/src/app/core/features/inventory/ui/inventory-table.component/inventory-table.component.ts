import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { ProductInterface } from '../../../../models/interfaces/product.interface';
import { DatePipe, DecimalPipe } from '@angular/common';
import { describeMovement } from '../../../../services/catalog.rules';

@Component({
  selector: 'app-inventory-table',
  standalone: true,
  imports: [DecimalPipe, DatePipe],
  templateUrl: './inventory-table.component.html',
  styleUrl: './inventory-table.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class InventoryTableComponent {
  /** Exactly one server page — the component never slices this list. */
  readonly products = input.required<ProductInterface[]>();
  readonly totalItems = input.required<number>();
  readonly currentPage = input.required<number>();
  readonly totalPages = input.required<number>();
  readonly pageSize = input.required<number>();
  readonly selectedIds = input.required<Set<string>>();
  readonly isAllSelected = input.required<boolean>();
  /** `GET /admin/inventory` failed: the table shows why instead of pretending to be empty. */
  readonly error = input<string | null>(null);
  readonly loading = input<boolean>(false);

  readonly toggleSelectAll = output<void>();
  readonly toggleSelectItem = output<string>();
  readonly pageChanged = output<number>();
  readonly pageSizeChanged = output<number>();
  readonly requestMovement = output<{ product: ProductInterface; kind: 'issue' | 'receive' }>();
  readonly viewProductLedger = output<ProductInterface>();

  /** First row of the window the server returned, for "عرض 1–10 من 22". */
  rangeStart(): number {
    return this.totalItems() === 0 ? 0 : (this.currentPage() - 1) * this.pageSize() + 1;
  }

  rangeEnd(): number {
    return Math.min(this.currentPage() * this.pageSize(), this.totalItems());
  }

  isSelected(id: string): boolean {
    return this.selectedIds().has(id);
  }

  /** Ledger wording lives in `catalog.rules`, not in the template. */
  movementText(item: ProductInterface): string {
    return describeMovement(item.lastMovement);
  }

  onPageSize(event: Event): void {
    const select = event.target as HTMLSelectElement;
    this.pageSizeChanged.emit(Number(select.value));
  }
}
