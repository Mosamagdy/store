/** A single line submitted to PricingService (client sends productId + quantity only). */
export interface PricingInputLine {
  productId: string;
  quantity: number;
}

/** A priced line after product discounts/offers are applied. All cents are integers. */
export interface PricingLine {
  productId: string;
  nameEn: string;
  nameAr: string;
  sku: string;
  quantity: number;
  /** Catalog base price (integer piastres), authoritative (from DB, never client). */
  baseUnitPriceCents: number;
  /** Unit price after the product-level discount campaign, before offers/coupon. */
  discountedUnitPriceCents: number;
  productDiscountCents: number; // total for the whole line (base - discounted) * qty
  discountId: string | null;
  discountLabel: string | null;
  availableStock: number;
  isLive: boolean;
}

/** A free gift line produced by a GIFT offer (zero price, stock-aware). */
export interface GiftLine {
  productId: string;
  nameEn: string;
  nameAr: string;
  quantity: number;
  offerId: string;
  offerName: string;
}

export interface AppliedOffer {
  offerId: string;
  name: string;
  type: 'GIFT' | 'BUNDLE_PRICE';
  /** Reduction contributed by this offer in integer piastres. */
  discountCents: number;
}

export type PricingWarningCode =
  | 'OFFER_GIFT_OUT_OF_STOCK'
  | 'OFFER_GIFT_PARTIAL'
  | 'DISCOUNT_EXPIRED'
  | 'STOCK_REDUCED';

export interface PricingWarning {
  code: PricingWarningCode;
  message: string;
  productId?: string;
  offerId?: string;
}

export interface AppliedCoupon {
  code: string;
  couponId: string;
  discountCents: number;
  freeShipping: boolean;
}

export interface PricingResult {
  lines: PricingLine[];
  gifts: GiftLine[];
  appliedOffers: AppliedOffer[];
  coupon: AppliedCoupon | null;
  warnings: PricingWarning[];

  subtotalCents: number; // sum of baseUnitPrice × qty
  productDiscountCents: number; // sum of per-line product discounts
  offerDiscountCents: number; // sum of offer contributions (excludes gifts)
  couponDiscountCents: number;
  discountTotalCents: number; // product + offer + coupon
  shippingCents: number;
  totalCents: number; // subtotal - discountTotal + shipping
  currency: string;
}

export interface PricingContext {
  couponCode?: string | null;
  governorateCode?: string | null;
  userId?: string | null;
  guestEmail?: string | null;
  guestPhone?: string | null;
  /**
   * Whether the buyer has zero prior non-cancelled orders.
   * Leave undefined when unknown — firstOrderOnly coupons fail closed.
   */
  isFirstOrder?: boolean;
  /** Force recompute even for gifts; reserved for checkout vs preview parity. */
  now?: Date;
}
