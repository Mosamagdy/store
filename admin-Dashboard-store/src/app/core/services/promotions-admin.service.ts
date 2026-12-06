import { Injectable, WritableSignal, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, tap } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ApiEnvelope } from '../models/interfaces/auth.interface';

export interface DiscountCampaign {
  id: string;
  name: string;
  type: 'PERCENT' | 'FIXED';
  value: number;
  startsAt: string;
  endsAt: string;
  isActive: boolean;
  products?: { id: string; nameEn?: string; nameAr?: string; sku?: string }[];
  createdAt: string;
}

export interface CouponItem {
  id: string;
  code: string;
  type: 'PERCENT' | 'FIXED';
  value: number;
  maxDiscountCents?: number | null;
  startsAt: string;
  endsAt?: string | null;
  isActive: boolean;
  usageLimit?: number | null;
  perUserLimit?: number | null;
  minSubtotalCents?: number | null;
  firstOrderOnly?: boolean;
  redemptionCount?: number;
  createdAt: string;
}

export interface OfferItem {
  id: string;
  name: string;
  type: 'BUNDLE' | 'GIFT' | 'TIERED' | string;
  startsAt: string;
  endsAt?: string | null;
  isActive: boolean;
  items?: any[];
  createdAt: string;
}

@Injectable({
  providedIn: 'root',
})
export class PromotionsAdminService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = environment.apiUrl;

  readonly discounts = signal<DiscountCampaign[]>([]);
  readonly coupons = signal<CouponItem[]>([]);
  readonly offers = signal<OfferItem[]>([]);
  readonly loading = signal<boolean>(false);
  /**
   * Why the open tab is empty because the server said no, not because the
   * store has nothing. Only one tab is read at a time, so one message is
   * enough - the fetch that starts clears it and the one that fails writes it.
   */
  readonly error = signal<string | null>(null);

  // === DISCOUNTS ===
  fetchDiscounts(): Observable<ApiEnvelope<DiscountCampaign[]>> {
    this.loading.set(true);
    this.error.set(null);
    return this.http
      .get<ApiEnvelope<DiscountCampaign[]>>(`${this.apiUrl}/admin/discounts`)
      .pipe(
        tap({
          next: (res) => {
            if (res?.data) this.discounts.set(res.data);
            this.loading.set(false);
          },
          error: (err) => this.fail(this.discounts, err, 'تعذّر تحميل حملات التخفيض من الخادم.'),
        })
      );
  }

  createDiscount(payload: {
    name: string;
    type: 'PERCENT' | 'FIXED';
    value: number;
    startsAt: string;
    endsAt: string;
    isActive?: boolean;
    productIds?: string[];
  }): Observable<ApiEnvelope<DiscountCampaign>> {
    return this.http.post<ApiEnvelope<DiscountCampaign>>(
      `${this.apiUrl}/admin/discounts`,
      payload
    );
  }

  updateDiscount(
    id: string,
    payload: Partial<{
      name: string;
      type: 'PERCENT' | 'FIXED';
      value: number;
      startsAt: string;
      endsAt: string;
      isActive: boolean;
    }>
  ): Observable<ApiEnvelope<DiscountCampaign>> {
    return this.http.patch<ApiEnvelope<DiscountCampaign>>(
      `${this.apiUrl}/admin/discounts/${id}`,
      payload
    );
  }

  deleteDiscount(id: string): Observable<any> {
    return this.http.delete(`${this.apiUrl}/admin/discounts/${id}`);
  }

  // === COUPONS ===
  fetchCoupons(): Observable<ApiEnvelope<CouponItem[]>> {
    this.loading.set(true);
    this.error.set(null);
    return this.http
      .get<ApiEnvelope<CouponItem[]>>(`${this.apiUrl}/admin/coupons`)
      .pipe(
        tap({
          next: (res) => {
            if (res?.data) this.coupons.set(res.data);
            this.loading.set(false);
          },
          error: (err) => this.fail(this.coupons, err, 'تعذّر تحميل أكواد الكوبونات من الخادم.'),
        })
      );
  }

  createCoupon(payload: {
    code: string;
    type: 'PERCENT' | 'FIXED';
    value: number;
    maxDiscountCents?: number;
    startsAt: string;
    endsAt?: string;
    isActive?: boolean;
    usageLimit?: number;
    perUserLimit?: number;
    minSubtotalCents?: number;
    firstOrderOnly?: boolean;
  }): Observable<ApiEnvelope<CouponItem>> {
    return this.http.post<ApiEnvelope<CouponItem>>(
      `${this.apiUrl}/admin/coupons`,
      payload
    );
  }

  updateCoupon(
    id: string,
    payload: Partial<{
      type: 'PERCENT' | 'FIXED';
      value: number;
      maxDiscountCents?: number;
      startsAt: string;
      endsAt?: string;
      isActive: boolean;
      usageLimit?: number;
      perUserLimit?: number;
      minSubtotalCents?: number;
      firstOrderOnly?: boolean;
    }>
  ): Observable<ApiEnvelope<CouponItem>> {
    return this.http.patch<ApiEnvelope<CouponItem>>(
      `${this.apiUrl}/admin/coupons/${id}`,
      payload
    );
  }

  deleteCoupon(id: string): Observable<any> {
    return this.http.delete(`${this.apiUrl}/admin/coupons/${id}`);
  }

  // === OFFERS ===
  fetchOffers(): Observable<ApiEnvelope<OfferItem[]>> {
    this.loading.set(true);
    this.error.set(null);
    return this.http
      .get<ApiEnvelope<OfferItem[]>>(`${this.apiUrl}/admin/offers`)
      .pipe(
        tap({
          next: (res) => {
            if (res?.data) this.offers.set(res.data);
            this.loading.set(false);
          },
          error: (err) => this.fail(this.offers, err, 'تعذّر تحميل العروض من الخادم.'),
        })
      );
  }

  createOffer(payload: any): Observable<ApiEnvelope<OfferItem>> {
    return this.http.post<ApiEnvelope<OfferItem>>(
      `${this.apiUrl}/admin/offers`,
      payload
    );
  }

  updateOffer(id: string, payload: any): Observable<ApiEnvelope<OfferItem>> {
    return this.http.patch<ApiEnvelope<OfferItem>>(
      `${this.apiUrl}/admin/offers/${id}`,
      payload
    );
  }

  deleteOffer(id: string): Observable<any> {
    return this.http.delete(`${this.apiUrl}/admin/offers/${id}`);
  }

  /**
   * A failed read replaces its rows: yesterday's table under today's error
   * reads like a live one, which is what these tabs used to show.
   */
  private fail<T>(list: WritableSignal<T[]>, err: any, fallback: string): void {
    list.set([]);
    this.error.set(err?.error?.error?.message || fallback);
    this.loading.set(false);
  }
}
