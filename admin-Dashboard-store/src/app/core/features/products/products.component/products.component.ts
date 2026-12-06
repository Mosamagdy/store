import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { ProductService, PRODUCT_SORT_OPTIONS } from '../data-access/product.service';
import { ProductAdminService } from '../data-access/product-admin.service';
import { CategoryService } from '../data-access/category.service';
import { NotificationService } from '../../../services/notification.service';
import { AuthService } from '../../../services/auth.service';
import { ConfirmDialogComponent } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import { HttpErrorResponse } from '@angular/common/http';
import { ProductStatsComponent } from '../ui/product-stats.component/product-stats.component';
import { ProductFiltersComponent, CategoryChoice } from '../ui/product-filters.component/product-filters.component';
import { ProductListComponent } from '../ui/product-list.component/product-list.component';
import { ProductAuditTrailComponent } from '../ui/product-audit-trail.component/product-audit-trail.component';
import { ProductFormComponent } from '../ui/product-form.component/product-form.component';
import { ProductInterface } from '../../../models/interfaces/product.interface';
import { toCatalogCsv } from '../../../services/catalog.rules';
import { searchTermFromUrl } from '../../../shared/utils/deep-link';
import { UploadService } from '../../../services/upload.service';

@Component({
  selector: 'app-products',
  standalone: true,
  imports: [
    ProductStatsComponent,
    ProductFiltersComponent,
    ProductListComponent,
    ProductAuditTrailComponent,
    ProductFormComponent,
    ConfirmDialogComponent,
  ],
  templateUrl: './products.component.html',
  styleUrl: './products.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProductsComponent implements OnInit {
  readonly svc = inject(ProductService);
  private readonly productAdmin = inject(ProductAdminService);
  private readonly notifications = inject(NotificationService);
  readonly auth = inject(AuthService);
  private readonly categoryService = inject(CategoryService);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private readonly uploadService = inject(UploadService);

  readonly sortOptions = PRODUCT_SORT_OPTIONS.map((o) => ({ key: o.key, label: o.label }));

  // Dialog state
  readonly isFormOpen = signal(false);
  readonly selectedProductToEdit = signal<ProductInterface | null>(null);
  /** Feedback for bulk actions; the interceptor already toasts hard failures. */
  readonly actionNotice = signal<string | null>(null);

  readonly deleteDialogOpen = signal(false);
  readonly deleteBusy = signal(false);
  readonly deleteTargetId = signal<string | null>(null);
  readonly deleteDialogTitle = signal('حذف الصنف');
  readonly deleteDialogMessage = signal('سيُزال الصنف من الكتالوج (حذف منطقي). هل تريد المتابعة؟');
  readonly deleteDialogDetail = signal<string | null>(null);
  readonly deleteDialogSecondary = signal<string | null>(null);

  /** The API filters by category id, so the facet is keyed by id, not by name. */
  readonly categories = computed<CategoryChoice[]>(() =>
    this.categoryService.categories().map((c) => ({
      id: c.id,
      name: c.nameAr || c.name || c.nameEn || c.slug,
    })),
  );

  /** A section filter that failed to load is not a store with one section. */
  readonly categoriesError = this.categoryService.error;

  ngOnInit(): void {
    // One request per endpoint. The page used to call `GET /admin/products` twice
    // on init (once through `ProductService`, once through `ProductAdminService`).
    //
    // The list itself is loaded by the URL stream below: its first emission is the
    // `?q=` this page was opened with, so a hit chosen in the header search (or a
    // SKU clicked in a dashboard widget) reaches the table in the same request
    // instead of being overwritten by an unfiltered one.
    searchTermFromUrl(this.route, this.destroyRef).subscribe((term) =>
      this.svc.applyUrlSearch(term),
    );
    this.svc.loadStats().subscribe();
    this.svc.loadAuditTrail().subscribe();
    if (this.categoryService.categories().length === 0) {
      this.loadCategories();
    }
  }

  /** Reads the sections again; the store records the failure and the interceptor says it aloud. */
  loadCategories(): void {
    this.categoryService.fetchCategories().subscribe({ error: () => {} });
  }

  retryCategories(): void {
    this.loadCategories();
  }

  // Filter handlers — each one asks the server for a new page.
  onSearch(term: string): void { this.svc.setSearch(term); }
  onCategory(categoryId: string): void { this.svc.setCategory(categoryId); }
  onStatus(status: string): void { this.svc.setStatus(status); }
  onStockState(stockState: string): void { this.svc.setStockState(stockState); }
  onSort(key: string): void { this.svc.setSort(key); }
  onReset(): void {
    this.actionNotice.set(null);
    this.svc.resetFilters();
  }

  // Pagination handlers
  onPageChanged(page: number): void { this.svc.setPage(page); }
  onPageSizeChanged(size: number): void { this.svc.setPageSize(size); }

  // Selection handlers
  onToggleSelectAll(): void { this.svc.toggleSelectAll(); }
  onToggleSelectItem(id: string): void { this.svc.toggleSelectItem(id); }

  // Form / dialog
  openForm(): void {
    this.selectedProductToEdit.set(null);
    this.isFormOpen.set(true);
  }

  onEditProduct(prod: ProductInterface): void {
    this.selectedProductToEdit.set(prod);
    this.isFormOpen.set(true);
  }

  closeForm(): void {
    this.selectedProductToEdit.set(null);
    this.isFormOpen.set(false);
  }

  onProductSaved(): void {
    this.closeForm();
    this.svc.refreshAfterMutation();
  }

  /** Soft-delete via `DELETE /admin/products/:id`. */
  onDeleteProduct(id: string): void {
    this.deleteTargetId.set(id);
    this.deleteDialogTitle.set('حذف الصنف');
    this.deleteDialogMessage.set('سيُزال الصنف من الكتالوج (حذف منطقي). هل تريد المتابعة؟');
    this.deleteDialogDetail.set(null);
    this.deleteDialogSecondary.set(null);
    this.deleteDialogOpen.set(true);
  }

  /** Delete from the edit/details dialog — closes the form then opens confirm. */
  onDeleteFromDetails(id: string): void {
    this.closeForm();
    this.onDeleteProduct(id);
  }

  closeDeleteDialog(): void {
    if (this.deleteBusy()) return;
    this.deleteDialogOpen.set(false);
    this.deleteTargetId.set(null);
    this.deleteDialogSecondary.set(null);
    this.deleteDialogDetail.set(null);
  }

  confirmDeleteProduct(): void {
    const id = this.deleteTargetId();
    if (!id || this.deleteBusy()) return;
    this.deleteBusy.set(true);
    this.productAdmin.softDeleteProduct(id).subscribe({
      next: () => {
        this.deleteBusy.set(false);
        this.closeDeleteDialog();
        this.svc.removeProductFromList(id);
        this.notifications.success('تم حذف الصنف من الكتالوج.');
        this.svc.loadStats().subscribe();
        this.svc.loadAuditTrail().subscribe();
      },
      error: (err: HttpErrorResponse) => this.handleDeleteConflict(err, id),
    });
  }

  private handleDeleteConflict(err: HttpErrorResponse, id: string): void {
    this.deleteBusy.set(false);
    const code = err?.error?.error?.code as string | undefined;
    if (
      err.status === 409 &&
      (code === 'PRODUCT_HAS_OPEN_ORDERS' || code === 'PRODUCT_HAS_RESERVED_STOCK')
    ) {
      const reason =
        code === 'PRODUCT_HAS_OPEN_ORDERS'
          ? 'الصنف مرتبط بطلبات مفتوحة.'
          : 'يوجد رصيد محجوز على هذا الصنف.';
      this.deleteDialogTitle.set('تعذّر الحذف');
      this.deleteDialogMessage.set(`${reason} يمكنك أرشفته بدلاً من ذلك لإخفائه من المتجر.`);
      this.deleteDialogDetail.set(err?.error?.error?.message ?? null);
      this.deleteDialogSecondary.set('أرشفة بدلاً من الحذف');
      this.deleteTargetId.set(id);
      this.deleteDialogOpen.set(true);
      return;
    }
    this.closeDeleteDialog();
  }

  archiveInsteadOfDelete(): void {
    const id = this.deleteTargetId();
    if (!id) return;
    this.deleteBusy.set(true);
    this.svc.archiveProduct(id).subscribe({
      next: () => {
        this.deleteBusy.set(false);
        this.closeDeleteDialog();
        this.notifications.success('تمت أرشفة الصنف بدلاً من حذفه.');
      },
      error: () => {
        this.deleteBusy.set(false);
      },
    });
  }

  /** Archive a product (reversible). */
  onArchiveProduct(id: string): void {
    if (!confirm('هل تريد أرشفة هذا الصنف؟ يمكن إرجاعه لاحقًا.')) return;
    this.svc.archiveProduct(id).subscribe({
      next: () => this.notifications.success('تمت الأرشفة بنجاح.'),
      error: () => {},
    });
  }

  /** Restore an archived product back to draft. */
  onRestoreProduct(id: string): void {
    if (!confirm('هل تريد إرجاع هذا الصنف من الأرشيف؟')) return;
    this.svc.restoreProduct(id).subscribe({
      next: () => this.actionNotice.set('تمت الاسترجاع بنجاح.'),
      error: () => {},
    });
  }

  /** Upload a new primary image for a product and save it immediately. */
  onUpdateProductImage({ item, file }: { item: ProductInterface; file: File }): void {
    this.uploadService.uploadImage(file).subscribe({
      next: (res) => {
        const url = res?.data?.url;
        if (!url) return;
        this.svc.updateProductPrimaryImage(item.id, url).subscribe({
          next: () => this.actionNotice.set(`تم تحديث صورة "${item.name}" بنجاح.`),
          error: () => {},
        });
      },
      error: () => {},
    });
  }

  bulkArchive(): void {
    const ids = [...this.svc.selectedIds()];
    if (ids.length === 0) return;
    if (!confirm(`هل تريد أرشفة ${ids.length} صنفًا محدد؟`)) return;
    this.svc.bulkArchive(ids).subscribe({
      next: (res) => this.actionNotice.set(`تمت أرشفة ${res.affected} صنفًا.`),
      error: () => {},
    });
  }

  printCatalog(): void {
    window.print();
  }

  /** Exports the rows on screen — the browser never holds the whole catalogue. */
  exportCsv(): void {
    const rows = this.svc.products();
    if (rows.length === 0) return;
    const blob = new Blob([`\uFEFF${toCatalogCsv(rows)}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `catalog-page-${this.svc.page()}-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }
}
