import { Injectable, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, tap } from 'rxjs';
import { environment } from '../../../../../environments/environment';
import { ApiEnvelope } from '../../../models/interfaces/auth.interface';

export interface CategoryItem {
  id: string;
  slug: string;
  name: string;
  nameAr?: string;
  nameEn?: string;
  image?: string | null;
  productCount?: number;
  isActive?: boolean;
}

@Injectable({
  providedIn: 'root',
})
export class CategoryService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = environment.apiUrl;

  readonly categories = signal<CategoryItem[]>([]);
  readonly loading = signal<boolean>(false);
  /**
   * An empty section filter is only honest when the server really has no
   * sections; when the read failed it has to say so instead of quietly
   * offering "الكل" as the single choice.
   */
  readonly error = signal<string | null>(null);

  /**
   * Admin product form / filters need every active category, including those
   * with zero LIVE products. Public `GET /categories` hides empty sections, so
   * the dashboard reads `GET /admin/categories` (same source as inventory).
   */
  fetchCategories(): Observable<ApiEnvelope<CategoryItem[]>> {
    this.loading.set(true);
    this.error.set(null);
    return this.http
      .get<ApiEnvelope<CategoryItem[]>>(`${this.apiUrl}/admin/categories`)
      .pipe(
        tap({
          next: (res) => {
            const rows = (res?.data ?? [])
              .filter((c) => c && c.isActive !== false)
              .map((c) => ({
                ...c,
                name: c.nameAr || c.nameEn || c.name || c.slug,
              }));
            this.categories.set(rows);
            this.loading.set(false);
          },
          error: (err) => {
            this.categories.set([]);
            this.error.set(err?.error?.error?.message || 'تعذّر تحميل الأقسام من الخادم.');
            this.loading.set(false);
          },
        })
      );
  }
}
