/** Domain events emitted to notification drivers. Keep names stable. */
export const NotificationEvents = {
  ORDER_PLACED: 'ORDER_PLACED',
  ORDER_PAID: 'ORDER_PAID',
  ORDER_SHIPPED: 'ORDER_SHIPPED',
  ORDER_DELIVERED: 'ORDER_DELIVERED',
  ORDER_CANCELLED: 'ORDER_CANCELLED',
  /** Raised by the stock ledger when a product falls to/below its own threshold. */
  LOW_STOCK: 'LOW_STOCK',
} as const;

export type NotificationEvent = (typeof NotificationEvents)[keyof typeof NotificationEvents];

export const NOTIFICATION_EVENT_VALUES = Object.values(NotificationEvents);

export interface NotificationPayload {
  event: NotificationEvent;
  orderId?: string;
  orderNumber?: string;
  userId?: string | null;
  email?: string | null;
  phone?: string | null;
  /** Money snapshot for order-scoped events, in integer piastres. */
  totalCents?: number;
  /** Stock context for LOW_STOCK. */
  productId?: string;
  sku?: string;
  productName?: string;
  availableStock?: number;
  lowStockThreshold?: number;
  /** Free-form context; never include secrets or full payment tokens. */
  data?: Record<string, unknown>;
}
