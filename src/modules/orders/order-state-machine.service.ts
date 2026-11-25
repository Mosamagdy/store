import { OrderStatus } from '@prisma/client';

/**
 * Allowed order transitions. Kept as one pure module so both the state
 * machine service and tests read the same source of truth.
 *
 *  AWAITING_PAYMENT ─▶ PREPARING ─▶ SHIPPING ─▶ DELIVERED ─▶ REFUNDED
 *        │                │            │
 *        └────────────────┴────────────┴──▶ CANCELLED
 */
export const ALLOWED_TRANSITIONS: Readonly<Record<OrderStatus, readonly OrderStatus[]>> = {
  [OrderStatus.AWAITING_PAYMENT]: [OrderStatus.PREPARING, OrderStatus.CANCELLED],
  [OrderStatus.PREPARING]: [OrderStatus.SHIPPING, OrderStatus.CANCELLED],
  [OrderStatus.SHIPPING]: [OrderStatus.DELIVERED, OrderStatus.CANCELLED],
  [OrderStatus.DELIVERED]: [OrderStatus.REFUNDED],
  [OrderStatus.CANCELLED]: [],
  [OrderStatus.REFUNDED]: [],
};

export function canTransition(from: OrderStatus, to: OrderStatus): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to);
}

export function isTerminal(status: OrderStatus): boolean {
  return ALLOWED_TRANSITIONS[status].length === 0;
}

/**
 * How stock must react to a transition. The state machine never touches
 * stock itself — it only declares the intent, and OrderStatusService calls
 * StockReservationService (the sole stock mutator) inside the same tx.
 */
export type StockEffect = 'NONE' | 'DISPATCH' | 'RELEASE' | 'RETURN';

export function stockEffectFor(from: OrderStatus, to: OrderStatus): StockEffect {
  switch (to) {
    case OrderStatus.PREPARING:
      // Confirmed order: reserved stock becomes sold.
      return 'DISPATCH';
    case OrderStatus.CANCELLED:
      // Before dispatch, reserved stock simply goes back to available.
      return from === OrderStatus.AWAITING_PAYMENT ? 'RELEASE' : 'RETURN';
    case OrderStatus.REFUNDED:
      return 'RETURN';
    default:
      return 'NONE';
  }
}
