/** Stable machine-readable error codes — clients may branch on these. */
export const ErrorCodes = {
  VALIDATION_FAILED: 'VALIDATION_FAILED',
  UNAUTHORIZED: 'UNAUTHORIZED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  THROTTLING: 'THROTTLING',
  // A 400 that did not come from the DTO pipe (ParseUUIDPipe, service-level
  // BadRequestException). It must not be reported as INTERNAL: the request was
  // understood and rejected on purpose, and clients branch on this code.
  BAD_REQUEST: 'BAD_REQUEST',
  INTERNAL: 'INTERNAL',

  INSUFFICIENT_STOCK: 'INSUFFICIENT_STOCK',
  STOCK_ADJUSTMENT_NEGATIVE: 'STOCK_ADJUSTMENT_NEGATIVE',

  // The request was valid but the app could not serve it right now: a
  // transaction ran out of its time budget (P2028), the connection pool refused
  // another client, or the database was unreachable (P1001). Nothing was
  // written, so the client can retry the same request safely.
  SERVICE_BUSY: 'SERVICE_BUSY',

  INVALID_STATUS_TRANSITION: 'INVALID_STATUS_TRANSITION',
  ORDER_NOT_PAYABLE: 'ORDER_NOT_PAYABLE',
  ORDER_EXPIRED: 'ORDER_EXPIRED',

  COUPON_INVALID: 'COUPON_INVALID',
  COUPON_EXPIRED: 'COUPON_EXPIRED',
  COUPON_LIMIT_REACHED: 'COUPON_LIMIT_REACHED',
  COUPON_MIN_SUBTOTAL: 'COUPON_MIN_SUBTOTAL',
  COUPON_NOT_APPLICABLE: 'COUPON_NOT_APPLICABLE',

  /** Offer maxUses exhausted under concurrent checkout (CAS miss). */
  OFFER_LIMIT_REACHED: 'OFFER_LIMIT_REACHED',

  CART_EMPTY: 'CART_EMPTY',
  CART_ITEM_UNAVAILABLE: 'CART_ITEM_UNAVAILABLE',

  PAYMENT_SIGNATURE_INVALID: 'PAYMENT_SIGNATURE_INVALID',
  PAYMENT_AMOUNT_MISMATCH: 'PAYMENT_AMOUNT_MISMATCH',
  PAYMENT_PROVIDER_UNAVAILABLE: 'PAYMENT_PROVIDER_UNAVAILABLE',
  PAYMENT_ORDER_NOT_FOUND: 'PAYMENT_ORDER_NOT_FOUND',

  IDEMPOTENCY_CONFLICT: 'IDEMPOTENCY_CONFLICT',
  SHIPPING_ZONE_REQUIRED: 'SHIPPING_ZONE_REQUIRED',

  PRODUCT_HAS_OPEN_ORDERS: 'PRODUCT_HAS_OPEN_ORDERS',
  PRODUCT_HAS_RESERVED_STOCK: 'PRODUCT_HAS_RESERVED_STOCK',
  PRODUCT_PURGE_NOT_ALLOWED: 'PRODUCT_PURGE_NOT_ALLOWED',
  /** Soft-deleted catalogue product — clients should treat the URL as gone. */
  PRODUCT_GONE: 'PRODUCT_GONE',
} as const;

export type ErrorCode = (typeof ErrorCodes)[keyof typeof ErrorCodes];
