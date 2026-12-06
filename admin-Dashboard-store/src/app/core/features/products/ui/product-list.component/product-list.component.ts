import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { ProductInterface } from '../../../../models/interfaces/product.interface';
import { DatePipe, DecimalPipe } from '@angular/common';
import { describeMovement } from '../../../../services/catalog.rules';
import { environment } from '../../../../../../environments/environment';

@Component({
  selector: 'app-product-list',
  standalone: true,
  imports: [DecimalPipe, DatePipe],
  templateUrl: './product-list.component.html',
  styleUrl: './product-list.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProductListComponent {
  /** Exactly one server page — the component never filters or slices this list. */
  readonly products = input.required<ProductInterface[]>();
  readonly totalItems = input.required<number>();
  readonly currentPage = input.required<number>();
  readonly totalPages = input.required<number>();
  readonly pageSize = input.required<number>();
  readonly selectedIds = input.required<Set<string>>();
  readonly isAllSelected = input.required<boolean>();
  /** `GET /admin/products` failed: the table says so instead of looking empty. */
  readonly error = input<string | null>(null);
  readonly loading = input<boolean>(false);
  readonly canDeleteProducts = input(true);

  readonly toggleSelectAll = output<void>();
  readonly toggleSelectItem = output<string>();
  readonly pageChanged = output<number>();
  readonly pageSizeChanged = output<number>();
  readonly editProduct = output<ProductInterface>();
  readonly deleteProduct = output<string>();
  readonly archiveProduct = output<string>();
  readonly restoreProduct = output<string>();
  readonly updateProductImage = output<{ item: ProductInterface; file: File }>();

  /** First row of the window the server returned, for "عرض 1–20 من 22". */
  rangeStart = computed(() =>
    this.totalItems() === 0 ? 0 : (this.currentPage() - 1) * this.pageSize() + 1,
  );

  rangeEnd = computed(() => Math.min(this.currentPage() * this.pageSize(), this.totalItems()));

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

  getImageFullUrl(url: string | null | undefined): string {
    if (!url) return '';
    if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('data:')) return url;
    const backendOrigin = environment.apiUrl.replace(/\/api\/v1\/?$/, '');
    return `${backendOrigin}${url.startsWith('/') ? '' : '/'}${url}`;
  }

  onImageFileSelected(item: ProductInterface, event: Event): void {
    const input = event.target as HTMLInputElement;
    if (input.files && input.files.length > 0) {
      this.updateProductImage.emit({ item, file: input.files[0] });
      input.value = '';
    }
  }
}
