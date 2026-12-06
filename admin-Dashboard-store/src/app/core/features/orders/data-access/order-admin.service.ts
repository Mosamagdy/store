import { Injectable, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map, tap } from 'rxjs';
import { environment } from '../../../../../environments/environment';
import { ApiEnvelope } from '../../../models/interfaces/auth.interface';
import { queryParams } from '../../../shared/utils/query-params';

/**
 * A single order row as the admin table/reports need it: FLAT.
 *
 * `GET /admin/orders` does not return these fields where they are read here —
 * its `toOrderView` mapper nests them under `totals`, `payment`, `shipping`,
 * `receiver` and `address` and renames `createdAt` to `placedAt`. Binding the
 * raw payload directly produced `NaN ج.م`, an empty payment badge (the row's
 * `paymentStatus` was `undefined`, so `.toLowerCase()` threw during render) and
 * a blank date. `mapOrder` below is the one boundary that turns the server's
 * nested view into this shape; nothing in a template may assume the raw wire
 * format.
 */
export interface OrderAdminItem {
  id: string;
  orderNumber: string;
  status: string;
  paymentStatus: string;
  paymentMethod: string;
  subtotalCents: number;
  discountCents: number;
  shippingCostCents: number;
  totalCents: number;
  currency: string;
  carrier: string | null;
  trackingNumber: string | null;
  isGuest: boolean;
  /** Delivery receiver: the only customer identity the admin order view carries. */
  customerName: string;
  customerContact: string;
  governorate: string | null;
  couponCode: string | null;
  notes: string | null;
  shippingAddress: {
    governorate: string | null;
    city: string | null;
    street: string | null;
    building: string | null;
    floor: string | null;
    notes: string | null;
  };
  items: Array<{
    id: string;
    sku: string;
    productName: string;
    quantity: number;
    unitPriceCents: number;
    totalCents: number;
    isGift: boolean;
  }>;
  createdAt: string;
  updatedAt: string;
}

@Injectable({
  providedIn: 'root',
})
export class OrderAdminService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = `${environment.apiUrl}/admin/orders`;

  readonly orders = signal<OrderAdminItem[]>([]);
  readonly loading = signal<boolean>(false);
  readonly total = signal<number>(0);
  readonly page = signal<number>(1);
  /** Why the table is empty, when it is empty because the server said no. */
  readonly error = signal<string | null>(null);

  /**
   * `q` is the parameter `AdminListOrdersQueryDto` declares. The store used to
   * send `search`, and the global ValidationPipe runs with
   * `forbidNonWhitelisted`, so every typed-in term came back as a 400 that
   * emptied the table without saying why.
   */
  fetchOrders(params?: {
    page?: number;
    limit?: number;
    status?: string;
    paymentStatus?: string;
    unpaid?: boolean;
    paymentExpiringSoon?: boolean;
    q?: string;
    order?: 'asc' | 'desc';
    /**
     * Inclusive ISO bounds. `AdminListOrdersQueryDto` turns them into
     * `createdAt.gte/lte`, so a period is decided by the database and not by
     * whatever slice of rows the browser happens to hold.
     */
    from?: string;
    to?: string;
  }): Observable<ApiEnvelope<OrderAdminItem[]>> {
    this.loading.set(true);
    this.error.set(null);
    const httpParams = queryParams(params ?? {});

    return this.http.get<ApiEnvelope<OrderAdminItem[]>>(this.apiUrl, { params: httpParams }).pipe(
      tap({
        next: (res) => {
          if (Array.isArray(res?.data)) {
            this.orders.set(res.data.map((o) => this.mapOrder(o)));
          }
          if (res?.meta) {
            const meta = res.meta as any;
            if (meta.total !== undefined) this.total.set(meta.total);
            if (meta.page !== undefined) this.page.set(meta.page);
          }
          this.loading.set(false);
        },
        error: (err) => {
          // Stale rows must not sit under a fresh failure: the page says what
          // went wrong instead of showing whatever the last answer happened to be.
          this.orders.set([]);
          this.total.set(0);
          this.error.set(
            err?.error?.error?.message || 'تعذّر تحميل الطلبات من الخادم.',
          );
          this.loading.set(false);
        },
      })
    );
  }

  getOrderById(id: string): Observable<ApiEnvelope<OrderAdminItem>> {
    return this.http
      .get<ApiEnvelope<any>>(`${this.apiUrl}/${id}`)
      .pipe(map((res) => ({ ...res, data: this.mapOrder(res.data) })));
  }

  /**
   * Flatten the API's nested `toOrderView` payload into `OrderAdminItem`. Money
   * arrives under `totals`, the payment pair under `payment`, the courier under
   * `shipping` and the recipient under `receiver`; `createdAt` is published as
   * `placedAt`. Every field is defaulted so a missing branch renders as an empty
   * string / zero rather than throwing on `undefined.toLowerCase()`.
   */
  private mapOrder(raw: any): OrderAdminItem {
    const totals = raw?.totals ?? {};
    const payment = raw?.payment ?? {};
    const shipping = raw?.shipping ?? {};
    const address = raw?.address ?? {};
    const receiver = raw?.receiver ?? {};
    return {
      id: raw?.id ?? '',
      orderNumber: raw?.orderNumber ?? '',
      status: raw?.status ?? '',
      paymentStatus: payment.status ?? '',
      paymentMethod: payment.method ?? '',
      subtotalCents: totals.subtotalCents ?? 0,
      discountCents: totals.discountTotalCents ?? 0,
      shippingCostCents: totals.shippingCents ?? 0,
      totalCents: totals.totalCents ?? 0,
      currency: totals.currency ?? 'EGP',
      carrier: shipping.carrier ?? null,
      trackingNumber: shipping.trackingNumber ?? null,
      isGuest: !!raw?.isGuest,
      customerName: receiver.name ?? '',
      customerContact: receiver.phone ?? receiver.name ?? '',
      governorate: raw?.governorate ?? null,
      couponCode: raw?.couponCode ?? null,
      notes: raw?.notes ?? null,
      shippingAddress: {
        governorate: address.governorate ?? raw?.governorate ?? null,
        city: address.city ?? null,
        street: address.street ?? null,
        building: address.building ?? null,
        floor: address.floor ?? null,
        notes: raw?.notes ?? null,
      },
      items: (raw?.items ?? []).map((it: any) => ({
        id: it?.id ?? '',
        sku: it?.sku ?? '',
        productName: it?.name ?? '',
        quantity: it?.quantity ?? 0,
        unitPriceCents: it?.unitPriceCents ?? 0,
        totalCents: it?.totalCents ?? 0,
        isGift: !!it?.isGift,
      })),
      createdAt: raw?.placedAt ?? raw?.createdAt ?? '',
      updatedAt: raw?.updatedAt ?? '',
    };
  }

  // Backend contract (PATCH /admin/orders/:id/status) expects `{ to, expectedFrom, note }`.
  // `expectedFrom` enables optimistic concurrency: the server rejects with 409 if the
  // order moved to a different status since the row was rendered in the UI.
  updateStatus(
    id: string,
    to: string,
    expectedFrom?: string,
    note?: string
  ): Observable<ApiEnvelope<OrderAdminItem>> {
    const payload: { to: string; expectedFrom?: string; note?: string } = { to };
    if (expectedFrom) payload.expectedFrom = expectedFrom;
    if (note) payload.note = note;
    return this.http.patch<ApiEnvelope<OrderAdminItem>>(
      `${this.apiUrl}/${id}/status`,
      payload
    );
  }

  updateShipping(
    id: string,
    payload: { carrier: string; trackingNumber: string }
  ): Observable<ApiEnvelope<OrderAdminItem>> {
    return this.http.patch<ApiEnvelope<OrderAdminItem>>(
      `${this.apiUrl}/${id}/shipping`,
      payload
    );
  }

  updateAddress(id: string, address: any): Observable<ApiEnvelope<OrderAdminItem>> {
    return this.http.patch<ApiEnvelope<OrderAdminItem>>(`${this.apiUrl}/${id}/address`, address);
  }

  bulkUpdateStatus(
    ids: string[],
    to: string,
    note?: string,
  ): Observable<ApiEnvelope<{ updated: number; failed: number }>> {
    return this.http.post<ApiEnvelope<{ updated: number; failed: number }>>(
      `${this.apiUrl}/bulk/status`,
      { ids, to, note },
    );
  }

  /** Opens a server-streamed CSV (respects the same filters as the list). */
  exportCsvUrl(params: Record<string, string | boolean | undefined>): string {
    const qp = queryParams(params);
    const qs = qp.toString();
    return `${this.apiUrl}/export.csv${qs ? `?${qs}` : ''}`;
  }
}
