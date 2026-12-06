import { Injectable, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, catchError, finalize, map, of } from 'rxjs';
import { environment } from '../../../../../environments/environment';
import { queryParams } from '../../../shared/utils/query-params';

/** `GET /admin/dashboard/financials` — mirrored field for field. */
export interface FinancialsReport {
  range: { from: string | null; to: string | null };
  revenue: {
    statuses: string[];
    ordersCount: number;
    grossCents: number;
    discountCents: number;
    shippingCents: number;
    netCents: number;
    averageOrderValueCents: number;
  };
  orders: {
    total: number;
    byStatus: Record<string, number>;
    byPaymentStatus: Record<string, number>;
  };
  generatedAt: string;
}

export interface FinancialRange {
  /** Inclusive ISO lower bound; omit for "since the first order". */
  from?: string;
  /** Inclusive ISO upper bound; omit for "up to now". */
  to?: string;
}

/**
 * Reads the period financial aggregates.
 *
 * The page used to add up whatever order rows it had loaded (a 100-row cap) and
 * present that as the store's revenue. Every number here is a SQL aggregate the
 * server produced over the whole window, so the report says the same thing on a
 * store with ten orders as on one with ten thousand. A failed read clears the
 * figures and leaves the server's message: an outage is never shown as a
 * quarter with no sales.
 */
@Injectable({ providedIn: 'root' })
export class ReportService {
  private http = inject(HttpClient);
  private apiUrl = `${environment.apiUrl}/admin/dashboard/financials`;

  private _report = signal<FinancialsReport | null>(null);
  private _loading = signal<boolean>(false);
  private _error = signal<string | null>(null);

  report = this._report.asReadonly();
  loading = this._loading.asReadonly();
  error = this._error.asReadonly();

  fetchFinancials(range: FinancialRange = {}): Observable<FinancialsReport | null> {
    this._loading.set(true);
    this._error.set(null);

    const params = queryParams({ from: range.from, to: range.to });

    return this.http.get<{ data: FinancialsReport }>(this.apiUrl, { params }).pipe(
      map((res) => res?.data ?? null),
      map((report) => {
        // An envelope without a body is a failure, not a zero-revenue period.
        if (report === null) throw new Error('empty-response');
        this._report.set(report);
        return report;
      }),
      catchError((err) => {
        this._report.set(null);
        this._error.set(err?.error?.error?.message || 'تعذّر تحميل الأرقام المالية من الخادم.');
        return of(null);
      }),
      finalize(() => this._loading.set(false)),
    );
  }
}
