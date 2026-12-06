import { NotificationSeverity, Prisma } from '@prisma/client';
import type { NotificationEvent, NotificationPayload } from './events.js';

/**
 * A notification row ready to be persisted in `AdminNotification`.
 * Kept separate from the Prisma type so drivers never have to know the storage
 * shape, and so the text of an alert lives in exactly one place.
 */
export interface NotificationDraft {
  event: NotificationEvent;
  title: string;
  body: string | null;
  severity: NotificationSeverity;
  /** SPA route the admin bell navigates to. */
  link: string | null;
  refType: string | null;
  refId: string | null;
  meta: Prisma.InputJsonValue | null;
}

/** Integer piastres -> whole pounds, formatted for an Arabic admin UI. */
function egp(cents: number | undefined): string {
  if (cents === undefined) return '—';
  return `${Math.round(cents / 100)} ج.م`;
}

/**
 * Every event maps to exactly one draft. Unknown events fall through to a
 * generic row rather than being dropped, so adding an event never silently
 * loses an alert.
 */
const TEMPLATES: Record<NotificationEvent, (p: NotificationPayload) => Omit<NotificationDraft, 'event'>> = {
  ORDER_PLACED: (p) => ({
    title: `طلب جديد ${p.orderNumber ?? ''}`.trim(),
    body: p.totalCents === undefined ? null : `الإجمالي ${egp(p.totalCents)}`,
    severity: NotificationSeverity.INFO,
    link: '/orders',
    refType: 'Order',
    refId: p.orderId ?? null,
    meta: { orderNumber: p.orderNumber ?? null },
  }),
  ORDER_PAID: (p) => ({
    title: `تم تحصيل الطلب ${p.orderNumber ?? ''}`.trim(),
    body: p.totalCents === undefined ? null : `المحصّل ${egp(p.totalCents)}`,
    severity: NotificationSeverity.INFO,
    link: '/orders',
    refType: 'Order',
    refId: p.orderId ?? null,
    meta: { orderNumber: p.orderNumber ?? null },
  }),
  ORDER_SHIPPED: (p) => ({
    title: `تم شحن الطلب ${p.orderNumber ?? ''}`.trim(),
    body: null,
    severity: NotificationSeverity.INFO,
    link: '/orders',
    refType: 'Order',
    refId: p.orderId ?? null,
    meta: { orderNumber: p.orderNumber ?? null },
  }),
  ORDER_DELIVERED: (p) => ({
    title: `تم تسليم الطلب ${p.orderNumber ?? ''}`.trim(),
    body: null,
    severity: NotificationSeverity.INFO,
    link: '/orders',
    refType: 'Order',
    refId: p.orderId ?? null,
    meta: { orderNumber: p.orderNumber ?? null },
  }),
  ORDER_CANCELLED: (p) => ({
    title: `تم إلغاء الطلب ${p.orderNumber ?? ''}`.trim(),
    body: null,
    severity: NotificationSeverity.WARNING,
    link: '/orders',
    refType: 'Order',
    refId: p.orderId ?? null,
    meta: { orderNumber: p.orderNumber ?? null },
  }),
  LOW_STOCK: (p) => ({
    title: `مخزون منخفض: ${p.productName ?? p.sku ?? '—'}`,
    body:
      p.availableStock === undefined
        ? null
        : `المتاح ${p.availableStock} · حد التنبيه ${p.lowStockThreshold ?? 0}`,
    severity: NotificationSeverity.CRITICAL,
    link: '/inventory',
    refType: 'Product',
    refId: p.productId ?? null,
    meta: { sku: p.sku ?? null, availableStock: p.availableStock ?? null },
  }),
};

export function buildDraft(payload: NotificationPayload): NotificationDraft {
  const template = TEMPLATES[payload.event];
  if (!template) {
    return {
      event: payload.event,
      title: payload.event,
      body: null,
      severity: NotificationSeverity.INFO,
      link: null,
      refType: null,
      refId: payload.orderId ?? null,
      meta: (payload.data as Prisma.InputJsonObject | undefined) ?? null,
    };
  }
  return { event: payload.event, ...template(payload) };
}
