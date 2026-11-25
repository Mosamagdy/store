import type { Lang } from '../../../common/utils/i18n.util.js';
import { localized } from '../../../common/utils/i18n.util.js';

/** Order row joined with its items + payment — the shape every read returns. */
export interface OrderWithRelations {
  id: string;
  orderNumber: string;
  status: string;
  paymentMethod: string;
  paymentStatus: string;
  currency: string;
  subtotalCents: number;
  discountTotalCents: number;
  shippingCents: number;
  totalCents: number;
  couponCode: string | null;
  receiverName: string;
  receiverPhone: string | null;
  governorate: string;
  addressSnapshot: unknown;
  notes: string | null;
  shippingCarrier: string | null;
  shippingTrackingNumber: string | null;
  isGuest: boolean;
  expiresAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  items: {
    id: string;
    sku: string;
    nameEn: string;
    nameAr: string;
    unitPriceCents: number;
    finalUnitPriceCents: number;
    lineDiscountCents: number;
    quantity: number;
    isGift: boolean;
    totalCents: number;
  }[];
  payments?: { id: string; provider: string; status: string; amountCents: number }[];
}

/**
 * Public/admin order detail view. Snapshots are returned as stored (prices are
 * frozen at purchase) and no internal stock fields leak.
 */
export function toOrderView(order: OrderWithRelations, lang: Lang = 'en'): Record<string, unknown> {
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    status: order.status,
    payment: {
      method: order.paymentMethod,
      status: order.paymentStatus,
      attempts: (order.payments ?? []).map((p) => ({
        id: p.id,
        provider: p.provider,
        status: p.status,
        amountCents: p.amountCents,
      })),
    },
    totals: {
      subtotalCents: order.subtotalCents,
      discountTotalCents: order.discountTotalCents,
      shippingCents: order.shippingCents,
      totalCents: order.totalCents,
      currency: order.currency,
    },
    couponCode: order.couponCode,
    receiver: { name: order.receiverName, phone: order.receiverPhone },
    governorate: order.governorate,
    address: order.addressSnapshot,
    shipping: {
      carrier: order.shippingCarrier,
      trackingNumber: order.shippingTrackingNumber,
    },
    notes: order.notes,
    isGuest: order.isGuest,
    expiresAt: order.expiresAt,
    placedAt: order.createdAt,
    updatedAt: order.updatedAt,
    items: order.items.map((i) => ({
      id: i.id,
      sku: i.sku,
      name: localized(i, lang),
      unitPriceCents: i.unitPriceCents,
      finalUnitPriceCents: i.finalUnitPriceCents,
      lineDiscountCents: i.lineDiscountCents,
      quantity: i.quantity,
      isGift: i.isGift,
      totalCents: i.totalCents,
    })),
  };
}
