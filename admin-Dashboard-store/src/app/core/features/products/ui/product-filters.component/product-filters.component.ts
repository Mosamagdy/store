import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { CatalogFilterQuery } from '../../../../models/interfaces/product.interface';

/** Selectable category: the API filters by id, so the option value is the id. */
export interface CategoryChoice {
  id: string;
  name: string;
}

@Component({
  selector: 'app-product-filters',
  standalone: true,
  imports: [],
  templateUrl: './product-filters.component.html',
  styleUrl: './product-filters.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProductFiltersComponent {
  readonly query = input.required<CatalogFilterQuery>();
  readonly categories = input<CategoryChoice[]>([]);
  readonly sortOptions = input<{ key: string; label: string }[]>([]);
  readonly sortKey = input<string>('newest');

  readonly searchChanged = output<string>();
  readonly categoryChanged = output<string>();
  readonly statusChanged = output<string>();
  readonly stockStateChanged = output<string>();
  readonly sortChanged = output<string>();
  readonly reset = output<void>();

  /**
   * Status values are the API's own `ProductStatus` spellings, so a choice here
   * can never be silently dropped by the backend validator.
   */
  readonly statusOptions: { value: string; label: string }[] = [
    { value: 'LIVE', label: 'منشور (Live)' },
    { value: 'DRAFT', label: 'مسودة (Draft)' },
    { value: 'SCHEDULED', label: 'مجدول' },
    { value: 'ARCHIVED', label: 'مؤرشف' },
  ];

  /** The three states `?stockState=` can actually resolve. */
  readonly stockOptions: { value: string; label: string }[] = [
    { value: 'in', label: 'متوفر فوق حد الأمان' },
    { value: 'low', label: 'منخفض أو حرج' },
    { value: 'out', label: 'نافد' },
  ];

  onSearch(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.searchChanged.emit(input.value);
  }

  onCategory(event: Event): void {
    const select = event.target as HTMLSelectElement;
    this.categoryChanged.emit(select.value);
  }

  onStatus(event: Event): void {
    const select = event.target as HTMLSelectElement;
    this.statusChanged.emit(select.value);
  }

  onStockState(event: Event): void {
    const select = event.target as HTMLSelectElement;
    this.stockStateChanged.emit(select.value);
  }

  onSort(event: Event): void {
    const select = event.target as HTMLSelectElement;
    this.sortChanged.emit(select.value);
  }
}
