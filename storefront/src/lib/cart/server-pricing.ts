import type { BackendCartResponse } from '@/lib/api/cart-types';

/** Server-authoritative money (cents → display pounds). Never invent discounts client-side. */
export interface ServerCartPricing {
  subtotal: number;
  discountTotal: number;
  shipping: number;
  total: number;
  /** Integer piastres — used to detect preview drift before place-order. */
  totalCents: number;
  couponCode: string | null;
  currency: string;
}

export const EMPTY_SERVER_PRICING: ServerCartPricing = {
  subtotal: 0,
  discountTotal: 0,
  shipping: 0,
  total: 0,
  totalCents: 0,
  couponCode: null,
  currency: 'EGP',
};

type CentsPricing = {
  subtotalCents?: number;
  discountTotalCents?: number;
  shippingCents?: number;
  totalCents?: number;
  currency?: string;
};

export function mapCentsPricing(
  pricing: CentsPricing | null | undefined,
  couponCode: string | null = null,
): ServerCartPricing {
  if (!pricing) return EMPTY_SERVER_PRICING;
  const totalCents = pricing.totalCents ?? 0;
  return {
    subtotal: (pricing.subtotalCents ?? 0) / 100,
    discountTotal: (pricing.discountTotalCents ?? 0) / 100,
    shipping: (pricing.shippingCents ?? 0) / 100,
    total: totalCents / 100,
    totalCents,
    couponCode,
    currency: pricing.currency || 'EGP',
  };
}

export function mapBackendPricing(
  data: BackendCartResponse | null | undefined,
): ServerCartPricing {
  return mapCentsPricing(data?.pricing, data?.couponCode ?? null);
}
