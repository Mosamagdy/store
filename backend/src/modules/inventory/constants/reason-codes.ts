/** Stable reason codes written to the stock ledger. */
export const ReasonCodes = {
  CHECKOUT_RESERVE: 'CHECKOUT_RESERVE',
  CHECKOUT_RELEASE: 'CHECKOUT_RELEASE',
  ORDER_DISPATCH: 'ORDER_DISPATCH',
  ORDER_RETURN: 'ORDER_RETURN',
  ADMIN_ADJUST_IN: 'ADMIN_ADJUST_IN',
  ADMIN_ADJUST_OUT: 'ADMIN_ADJUST_OUT',
  GIFT_RESERVE: 'GIFT_RESERVE',
} as const;

export type ReasonCode = (typeof ReasonCodes)[keyof typeof ReasonCodes];
