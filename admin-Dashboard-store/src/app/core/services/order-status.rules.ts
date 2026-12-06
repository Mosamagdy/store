import { LotStatusEnum } from '../models/enums/lot-status.enum';

/**
 * The order-enum vocabulary of the API, in one place.
 *
 * `OrderStatus` and `PaymentStatus` are declared in `backend/prisma/schema.prisma`
 * and travel to the browser as those exact strings. The dashboard's status widget
 * and the orders table both name them, and they used to keep two hand-written
 * Arabic tables — one of which silently lacked CANCELLED/REFUNDED, so a cancelled
 * order appeared in the widget as the raw enum. Both now read this file.
 */

/** Mirrors `enum OrderStatus`. Order is the operational pipeline order. */
export const ORDER_STATUSES = [
  'AWAITING_PAYMENT',
  'PREPARING',
  'SHIPPING',
  'DELIVERED',
  'CANCELLED',
  'REFUNDED',
] as const;

export type OrderStatusValue = (typeof ORDER_STATUSES)[number];

export const ORDER_STATUS_LABEL_AR: Record<OrderStatusValue, string> = {
  AWAITING_PAYMENT: 'في انتظار الدفع',
  PREPARING: 'قيد التجهيز المعملي',
  SHIPPING: 'تم التسليم للشحن',
  DELIVERED: 'تم التوصيل بنجاح',
  CANCELLED: 'ملغي',
  REFUNDED: 'مسترجع',
};

/**
 * Presentation tone per status, mapped through the same lot-status tokens the
 * catalogue uses so the two pages cannot drift apart visually.
 */
export const ORDER_STATUS_TONE: Record<OrderStatusValue, LotStatusEnum> = {
  AWAITING_PAYMENT: LotStatusEnum.Low,
  PREPARING: LotStatusEnum.Low,
  SHIPPING: LotStatusEnum.Stable,
  DELIVERED: LotStatusEnum.Stable,
  CANCELLED: LotStatusEnum.Critical,
  REFUNDED: LotStatusEnum.Critical,
};

/** The statuses that still need a human action, i.e. "pending" for the admin. */
export const OPEN_ORDER_STATUSES: readonly OrderStatusValue[] = ['AWAITING_PAYMENT', 'PREPARING'];

/** Mirrors `enum PaymentStatus` as the admin endpoints expose it. */
export const PAYMENT_STATUS_LABEL_AR: Record<string, string> = {
  PENDING: 'بانتظار السداد',
  PAID: 'مدفوع بالكامل',
  UNPAID: 'غير مدفوع',
  FAILED: 'فشل السداد',
  REFUNDED: 'تم الاسترجاع',
};

/** Unknown values fall through untouched rather than being renamed into a lie. */
export function orderStatusLabel(status: string): string {
  return ORDER_STATUS_LABEL_AR[status as OrderStatusValue] ?? status;
}

export function paymentStatusLabel(status: string): string {
  return PAYMENT_STATUS_LABEL_AR[status] ?? status;
}

/** An unknown status is shown, never dropped: the admin must see it exist. */
export function orderStatusTone(status: string): LotStatusEnum {
  return ORDER_STATUS_TONE[status as OrderStatusValue] ?? LotStatusEnum.Draft;
}
