import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../../../environments/environment';
import { ApiEnvelope } from '../../../models/interfaces/auth.interface';

/** Mirrors the backend `ProductStatus` enum exactly (`schema.prisma`). */
export type AdminProductStatus = 'DRAFT' | 'LIVE' | 'SCHEDULED' | 'ARCHIVED';

export interface ProductImage {
  id?: string;
  url: string;
  alt?: string;
  isPrimary?: boolean;
}

export interface AdminProductItem {
  id: string;
  sku: string;
  slug: string;
  nameEn: string;
  nameAr: string;
  descriptionEn?: string;
  descriptionAr?: string;
  status: AdminProductStatus;
  basePriceCents: number;
  compareAtPriceCents?: number | null;
  currency: string;
  brand?: string | null;
  scheduledAt?: string | null;
  publishedAt?: string | null;
  totalStock: number;
  availableStock: number;
  reservedStock: number;
  lowStockThreshold: number;
  isFeatured: boolean;
  isPromo: boolean;
  perOrderLimit?: number | null;
  weightGrams?: number | null;
  category?: {
    id: string;
    slug: string;
    nameEn?: string;
    nameAr?: string;
    name?: string;
  };
  images: ProductImage[];
  createdAt: string;
  updatedAt: string;
}

export interface ProductImageInput {
  url: string;
  alt?: string;
  isPrimary?: boolean;
}

export interface CreateProductPayload {
  sku: string;
  slug?: string;
  nameEn: string;
  nameAr: string;
  descriptionEn?: string;
  descriptionAr?: string;
  categoryId: string;
  brand?: string;
  basePriceCents: number;
  compareAtPriceCents?: number;
  currency?: string;
  status?: AdminProductStatus;
  scheduledAt?: string;
  perOrderLimit?: number;
  weightGrams?: number;
  lowStockThreshold?: number;
  availableStock?: number;
  isFeatured?: boolean;
  isPromo?: boolean;
  images?: ProductImageInput[];
}

/**
 * The backend `UpdateProductDto` is literally
 * `PartialType(OmitType(CreateProductDto, ['sku']))`, so the patch accepts every
 * create field. It used to be hand-narrowed here, which is why the editor could
 * not send `status`, `scheduledAt`, `isFeatured`, `isPromo` or `images` and had
 * to fire a second request just to publish.
 */
export type UpdateProductPayload = Partial<Omit<CreateProductPayload, 'sku'>>;

/**
 * Commands and single-record reads for one product.
 *
 * The list itself belongs to `ProductService` only. This service used to expose a
 * second `fetchAdminProducts()` with its own page/total signals, and the page
 * called both on init — two identical requests, two competing sources of truth.
 * It is now a writer plus `getProductById()` for the editor, which needs the
 * description and image relations the table does not carry.
 */
@Injectable({
  providedIn: 'root',
})
export class ProductAdminService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = environment.apiUrl;

  getProductById(id: string): Observable<ApiEnvelope<AdminProductItem>> {
    return this.http.get<ApiEnvelope<AdminProductItem>>(
      `${this.apiUrl}/admin/products/${id}`
    );
  }

  createProduct(dto: CreateProductPayload): Observable<ApiEnvelope<AdminProductItem>> {
    return this.http.post<ApiEnvelope<AdminProductItem>>(
      `${this.apiUrl}/admin/products`,
      dto
    );
  }

  updateProduct(
    id: string,
    dto: UpdateProductPayload
  ): Observable<ApiEnvelope<AdminProductItem>> {
    return this.http.patch<ApiEnvelope<AdminProductItem>>(
      `${this.apiUrl}/admin/products/${id}`,
      dto
    );
  }

  updateStatus(
    id: string,
    status: AdminProductStatus,
    scheduledAt?: string
  ): Observable<ApiEnvelope<AdminProductItem>> {
    return this.http.patch<ApiEnvelope<AdminProductItem>>(
      `${this.apiUrl}/admin/products/${id}/status`,
      { status, scheduledAt }
    );
  }

  updatePromo(
    id: string,
    isPromo: boolean,
    isFeatured: boolean
  ): Observable<ApiEnvelope<AdminProductItem>> {
    return this.http.patch<ApiEnvelope<AdminProductItem>>(
      `${this.apiUrl}/admin/products/${id}/promo`,
      { isPromo, isFeatured }
    );
  }

  duplicateProduct(id: string): Observable<ApiEnvelope<AdminProductItem>> {
    return this.http.post<ApiEnvelope<AdminProductItem>>(
      `${this.apiUrl}/admin/products/${id}/duplicate`,
      {}
    );
  }

  deleteProductImage(productId: string, imageId: string): Observable<any> {
    return this.http.delete(
      `${this.apiUrl}/admin/products/${productId}/images/${imageId}`
    );
  }

  setPrimaryImage(productId: string, imageId: string): Observable<any> {
    return this.http.patch(
      `${this.apiUrl}/admin/products/${productId}/images/${imageId}/primary`,
      {}
    );
  }

  updateProductPrimaryImage(productId: string, imageUrl: string): Observable<any> {
    return this.http.patch(
      `${this.apiUrl}/admin/products/${productId}/primary-image`,
      { imageUrl }
    );
  }

  /** Soft-delete (`deletedAt`). Pass `purge` only for clean DRAFT hard-delete. */
  softDeleteProduct(id: string, purge = false): Observable<{ data?: { success?: boolean } }> {
    const qs = purge ? '?purge=true' : '';
    return this.http.delete<{ data?: { success?: boolean } }>(
      `${this.apiUrl}/admin/products/${id}${qs}`,
    );
  }
}
