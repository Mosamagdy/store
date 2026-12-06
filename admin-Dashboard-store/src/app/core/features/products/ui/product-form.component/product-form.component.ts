import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { CategoryService } from '../../data-access/category.service';
import {
  AdminProductStatus,
  CreateProductPayload,
  ProductAdminService,
} from '../../data-access/product-admin.service';
import { UploadService } from '../../../../services/upload.service';
import { AuthService } from '../../../../services/auth.service';
import { ProductInterface } from '../../../../models/interfaces/product.interface';
import { environment } from '../../../../../../environments/environment';


/** `datetime-local` wants `YYYY-MM-DDTHH:mm` in the browser's own zone. */
function toInputValue(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

@Component({
  selector: 'app-product-form',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './product-form.component.html',
  styleUrl: './product-form.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProductFormComponent implements OnInit {
  private readonly categoryService = inject(CategoryService);
  private readonly productAdminService = inject(ProductAdminService);
  private readonly uploadService = inject(UploadService);
  readonly auth = inject(AuthService);

  readonly isOpen = input.required<boolean>();
  readonly editingProduct = input<ProductInterface | null>(null);
  readonly close = output<void>();
  readonly productCreated = output<void>();
  readonly productUpdated = output<void>();
  /** Soft-delete request from the edit dialog (parent confirms + calls API). */
  readonly deleteRequested = output<string>();

  readonly categories = this.categoryService.categories;
  /** "No sections recorded" and "the sections would not load" are not the same. */
  readonly categoriesError = this.categoryService.error;

  // Form state
  readonly sku = signal('');
  readonly nameAr = signal('');
  readonly nameEn = signal('');
  readonly descriptionAr = signal('');
  readonly descriptionEn = signal('');
  readonly categoryId = signal('');
  readonly brand = signal('');
  readonly priceEgp = signal<number | null>(null);
  readonly compareAtPriceEgp = signal<number | null>(null);
  readonly lowStockThreshold = signal<number | null>(null);
  readonly availableStock = signal<number | null>(null);
  readonly status = signal<AdminProductStatus>('DRAFT');
  readonly scheduledAt = signal('');
  readonly isFeatured = signal(false);
  readonly isPromo = signal(false);

  // Image state. `imageUrl` is a fresh upload (replaces the set on save);
  // `currentImage` is what the catalogue already shows and is read-only here,
  // because the API only replaces images when a non-empty list is sent.
  readonly imageUrl = signal<string | null>(null);
  readonly currentImage = signal<string | null>(null);
  readonly isUploadingImage = signal<boolean>(false);
  readonly uploadError = signal<string | null>(null);

  readonly isSubmitting = signal<boolean>(false);
  readonly isLoadingDetail = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);

  readonly isEdit = computed(() => this.editingProduct() !== null);
  /** The status column of the table is the enum itself, so the select must cover all four. */
  readonly statusOptions: readonly AdminProductStatus[] = ['LIVE', 'DRAFT', 'SCHEDULED', 'ARCHIVED'];
  readonly STATUS_LABEL: Record<AdminProductStatus, string> = {
    LIVE: 'منشور (LIVE)',
    DRAFT: 'مسودة (DRAFT)',
    SCHEDULED: 'مجدول (SCHEDULED)',
    ARCHIVED: 'مؤرشف (ARCHIVED)',
  };

  constructor() {
    // The list payload is deliberately lean (no descriptions, no images), so an
    // edit session reads the full row from `GET /admin/products/:id`. The editor
    // used to derive the category by matching the display name and defaulted the
    // status to DRAFT, which silently unpublished archived and scheduled items.
    effect((onCleanup) => {
      const prod = this.editingProduct();
      if (!prod) {
        this.resetForm();
        return;
      }
      this.sku.set(prod.sku);
      this.nameAr.set(prod.name);
      this.nameEn.set(prod.subtitle);
      this.priceEgp.set(prod.priceEgp);
      this.compareAtPriceEgp.set(prod.originalPriceEgp ?? null);
      this.lowStockThreshold.set(prod.safetyStock);
      this.availableStock.set(prod.available ?? 0);
      if (prod.categoryId) this.categoryId.set(prod.categoryId);
      if (prod.imageUrl) this.currentImage.set(prod.imageUrl);
      this.isLoadingDetail.set(true);
      this.errorMessage.set(null);

      const sub = this.productAdminService.getProductById(prod.id).subscribe({
        next: (res) => {
          this.isLoadingDetail.set(false);
          const p = res?.data;
          if (!p) {
            this.errorMessage.set('لم يُرجع الخادم تفاصيل هذا الصنف.');
            return;
          }
          this.nameAr.set(p.nameAr || p.nameEn);
          this.nameEn.set(p.nameEn);
          this.descriptionAr.set(p.descriptionAr ?? '');
          this.descriptionEn.set(p.descriptionEn ?? '');
          this.brand.set(p.brand ?? '');
          this.status.set(p.status);
          this.scheduledAt.set(p.scheduledAt ? toInputValue(p.scheduledAt) : '');
          this.isFeatured.set(p.isFeatured);
          this.isPromo.set(p.isPromo);
          this.lowStockThreshold.set(p.lowStockThreshold);
          this.availableStock.set(p.availableStock ?? prod.available ?? 0);
          // Preferred: the foreign key the API actually filters and writes by.
          this.categoryId.set(p.category?.id ?? this.categoryId());
          this.currentImage.set(p.images?.find((img) => img.isPrimary)?.url ?? p.images?.[0]?.url ?? this.currentImage());
        },
        error: () => {
          this.isLoadingDetail.set(false);
          this.errorMessage.set('تعذّر تحميل تفاصيل الصنف من الخادم؛ الحقول الظاهرة مأخوذة من الجدول فقط.');
        },
      });
      onCleanup(() => sub.unsubscribe());
    });
  }

  ngOnInit(): void {
    if (this.categories().length === 0) {
      // The store keeps the failure in `error()` so the form can say the
      // section list is missing because the server would not answer.
      this.categoryService.fetchCategories().subscribe({ error: () => {} });
    }
  }

  onFileSelected(event: Event): void {
    const inputEl = event.target as HTMLInputElement;
    if (!inputEl.files || inputEl.files.length === 0) return;

    const file = inputEl.files[0];
    this.isUploadingImage.set(true);
    this.uploadError.set(null);

    this.uploadService.uploadImage(file).subscribe({
      next: (res) => {
        this.isUploadingImage.set(false);
        if (res?.data?.url) {
          this.imageUrl.set(res.data.url);
        }
      },
      error: (err: any) => {
        this.isUploadingImage.set(false);
        this.uploadError.set(
          err.error?.error?.message || 'فشل رفع الصورة إلى الخادم. يرجى تجربة ملف آخر.',
        );
      },
    });
  }

  /** Only discards an upload made in this session; the stored image is untouched. */
  removeImage(): void {
    this.imageUrl.set(null);
  }

  getImageFullUrl(url: string | null): string {
    if (!url) return '';
    if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('data:')) return url;
    const backendOrigin = environment.apiUrl.replace(/\/api\/v1\/?$/, '');
    return `${backendOrigin}${url.startsWith('/') ? '' : '/'}${url}`;
  }

  onSave(): void {
    if (!this.sku().trim()) {
      this.errorMessage.set('يرجى إدخال كود SKU فريد (أحرف إنجليزية وأرقام، مثل: EXR-SRM-001).');
      return;
    }
    if (!this.nameAr().trim()) {
      this.errorMessage.set('يرجى إدخال اسم الصنف بالعربية.');
      return;
    }
    if (!this.categoryId()) {
      this.errorMessage.set('يرجى اختيار التصنيف.');
      return;
    }
    const price = this.priceEgp();
    if (price === null || price <= 0) {
      this.errorMessage.set('السعر يجب أن يكون أكبر من صفر.');
      return;
    }
    const status = this.status();
    const scheduled = this.scheduledAt().trim();
    if (status === 'SCHEDULED' && !scheduled) {
      this.errorMessage.set('حالة "مجدول" تتطلب وقت نشر: بدون وقت يبقى الصنف مخفياً إلى الأبد.');
      return;
    }
    if (status === 'SCHEDULED' && Number.isNaN(new Date(scheduled).getTime())) {
      this.errorMessage.set('وقت النشر المجدول غير صالح.');
      return;
    }

    this.isSubmitting.set(true);
    this.errorMessage.set(null);

    // One request instead of the previous PATCH + PATCH /status pair. Prices are
    // sent in integer piastres; an empty "was price" is omitted rather than sent
    // as null, because PATCH leaves absent fields untouched and this form does
    // not claim to offer a discount-removal workflow.
    const fields: Omit<CreateProductPayload, 'sku'> = {
      nameAr: this.nameAr().trim(),
      nameEn: this.nameEn().trim() || this.nameAr().trim(),
      descriptionAr: this.descriptionAr().trim() || undefined,
      descriptionEn: this.descriptionEn().trim() || undefined,
      categoryId: this.categoryId(),
      brand: this.brand().trim() || undefined,
      basePriceCents: Math.round(price * 100),
      compareAtPriceCents: this.compareAtPriceEgp()
        ? Math.round(this.compareAtPriceEgp()! * 100)
        : undefined,
      lowStockThreshold: this.lowStockThreshold() ?? undefined,
      availableStock: this.availableStock() !== null ? Number(this.availableStock()) : undefined,
      status,
      scheduledAt: status === 'SCHEDULED' ? new Date(scheduled).toISOString() : undefined,
      isFeatured: this.isFeatured(),
      isPromo: this.isPromo(),
      images: this.imageUrl()
        ? [{ url: this.imageUrl()!, alt: this.nameAr().trim(), isPrimary: true }]
        : undefined,
    };

    const prodToEdit = this.editingProduct();
    const request = prodToEdit
      ? this.productAdminService.updateProduct(prodToEdit.id, fields)
      : this.productAdminService.createProduct({
          ...fields,
          sku: this.sku().trim().toUpperCase(),
        });

    request.subscribe({
      next: () => {
        this.isSubmitting.set(false);
        this.resetForm();
        if (prodToEdit) {
          this.productUpdated.emit();
        } else {
          this.productCreated.emit();
        }
        this.close.emit();
      },
      error: (err: any) => {
        this.isSubmitting.set(false);
        this.errorMessage.set(
          err.error?.error?.message ||
            (prodToEdit
              ? 'حدث خطأ أثناء تعديل الصنف في قاعدة البيانات.'
              : 'حدث خطأ أثناء حفظ الصنف في قاعدة البيانات.'),
        );
      },
    });
  }

  requestDelete(): void {
    const prod = this.editingProduct();
    if (!prod || !this.auth.canDeleteProducts()) return;
    this.deleteRequested.emit(prod.id);
  }

  private resetForm(): void {
    this.sku.set('');
    this.nameAr.set('');
    this.nameEn.set('');
    this.descriptionAr.set('');
    this.descriptionEn.set('');
    this.brand.set('');
    this.priceEgp.set(null);
    this.compareAtPriceEgp.set(null);
    this.lowStockThreshold.set(null);
    this.availableStock.set(null);
    this.status.set('DRAFT');
    this.scheduledAt.set('');
    this.isFeatured.set(false);
    this.isPromo.set(false);
    this.imageUrl.set(null);
    this.currentImage.set(null);
    this.errorMessage.set(null);
    this.uploadError.set(null);
  }
}
