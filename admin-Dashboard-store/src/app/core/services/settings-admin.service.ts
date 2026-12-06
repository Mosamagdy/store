import { Injectable, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, tap } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ApiEnvelope } from '../models/interfaces/auth.interface';

@Injectable({
  providedIn: 'root',
})
export class SettingsAdminService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = `${environment.apiUrl}/admin/settings`;

  readonly settings = signal<Record<string, any>>({});
  readonly loading = signal<boolean>(false);
  /**
   * Saved values the server refused to hand back. Without this the form opens
   * on empty fields and looks like an unconfigured store rather than an outage.
   */
  readonly error = signal<string | null>(null);

  fetchSettings(): Observable<ApiEnvelope<Record<string, any>>> {
    this.loading.set(true);
    this.error.set(null);
    return this.http.get<ApiEnvelope<Record<string, any>>>(this.apiUrl).pipe(
      tap({
        next: (res) => {
          if (res?.data) this.settings.set(res.data);
          this.loading.set(false);
        },
        error: (err) => {
          // The values a save would overwrite are not safe to keep showing.
          this.settings.set({});
          this.error.set(err?.error?.error?.message || 'تعذّر تحميل إعدادات المتجر من الخادم.');
          this.loading.set(false);
        },
      })
    );
  }

  updateSettings(settingsMap: Record<string, any>): Observable<ApiEnvelope<Record<string, any>>> {
    return this.http.put<ApiEnvelope<Record<string, any>>>(this.apiUrl, {
      settings: settingsMap,
    }).pipe(
      tap((res) => {
        if (res?.data) this.settings.set(res.data);
      })
    );
  }
}
