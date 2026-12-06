import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import {
  InventoryQuery,
  STOCK_STATE_OPTIONS,
} from '../../../../models/interfaces/inventory.interface';
import { CategoryOption } from '../../data-access/inventory.service';

@Component({
  selector: 'app-inventory-filters',
  standalone: true,
  imports: [],
  templateUrl: './inventory-filters.component.html',
  styleUrl: './inventory-filters.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class InventoryFiltersComponent {
  readonly query = input.required<InventoryQuery>();
  /** Real categories from `GET /admin/categories`, keyed by slug. */
  readonly categories = input<CategoryOption[]>([]);

  readonly searchChanged = output<string>();
  readonly categoryChanged = output<string>();
  readonly stateChanged = output<string>();
  readonly sortChanged = output<string>();
  readonly orderToggled = output<void>();
  readonly reset = output<void>();

  readonly sortBy = input<string>('availableStock');
  readonly order = input<'asc' | 'desc'>('asc');

  readonly stateOptions = STOCK_STATE_OPTIONS;

  readonly sortOptions: { value: string; label: string }[] = [
    { value: 'availableStock', label: 'المتاح للبيع' },
    { value: 'totalStock', label: 'الرصيد الفعلي' },
    { value: 'sku', label: 'رمز SKU' },
    { value: 'nameEn', label: 'الاسم اللاتيني' },
  ];

  onSearch(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.searchChanged.emit(input.value);
  }

  onCategory(event: Event): void {
    const select = event.target as HTMLSelectElement;
    this.categoryChanged.emit(select.value);
  }

  onState(event: Event): void {
    const select = event.target as HTMLSelectElement;
    this.stateChanged.emit(select.value);
  }

  onSort(event: Event): void {
    const select = event.target as HTMLSelectElement;
    this.sortChanged.emit(select.value);
  }
}
