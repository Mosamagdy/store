import { Injectable, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, tap } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ApiEnvelope } from '../models/interfaces/auth.interface';

export interface ShippingZone {
  id?: string;
  code: string;
  nameAr: string;
  nameEn: string;
  shippingCostCents: number;
  freeOverCents?: number | null;
  etaMinDays: number;
  etaMaxDays: number;
  isActive: boolean;
  createdAt?: string;
}

@Injectable({
  providedIn: 'root',
})
export class ShippingAdminService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = `${environment.apiUrl}/admin/shipping/zones`;

  readonly zones = signal<ShippingZone[]>([]);
  readonly loading = signal<boolean>(false);
  /** "No zones" and "the server would not answer" are different facts. */
  readonly error = signal<string | null>(null);

  fetchZones(): Observable<ApiEnvelope<ShippingZone[]>> {
    this.loading.set(true);
    this.error.set(null);
    return this.http.get<ApiEnvelope<ShippingZone[]>>(this.apiUrl).pipe(
      tap({
        next: (res) => {
          if (res?.data) this.zones.set(res.data);
          this.loading.set(false);
        },
        error: (err) => {
          this.zones.set([]);
          this.error.set(err?.error?.error?.message || 'تعذّر تحميل مناطق الشحن من الخادم.');
          this.loading.set(false);
        },
      })
    );
  }

  upsertZone(payload: ShippingZone): Observable<ApiEnvelope<ShippingZone>> {
    return this.http.post<ApiEnvelope<ShippingZone>>(this.apiUrl, payload);
  }

  deleteZone(code: string): Observable<void> {
    return this.http.delete<void>(`${this.apiUrl}/${code}`);
  }
}
