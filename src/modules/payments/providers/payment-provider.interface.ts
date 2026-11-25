import type { BillingSource } from './paymob/paymob-billing.js';

/**
 * Provider-agnostic contract so a second gateway could drop in without touching
 * PaymentsService.
 *
 * `paymentId` is ours, not the gateway's: it travels to Paymob as
 * `special_reference` and comes back on the callback, which is what lets a
 * delivery be matched to the exact attempt it belongs to even when the customer
 * started a second payment after abandoning the first.
 */
export interface StartPaymentInput {
  /** Our `Payment` row id, created as PENDING before this call. */
  paymentId: string;
  /** Our order uuid — sent to the provider as merchant order reference. */
  orderId: string;
  orderNumber: string;
  amountCents: number;
  currency: string;
  /** Real order rows; each provider maps them into its own required shape. */
  billing: BillingSource;
  /**
   * Seconds left in the order's own payment window, used to make the hosted
   * checkout expire together with the order. `null` means the order never
   * expires, so the provider's default lifetime applies.
   */
  expiresInSeconds: number | null;
}

export interface StartPaymentResult {
  provider: string;
  /** Hosted checkout page the browser is sent to. */
  checkoutUrl: string;
  /**
   * Gateway client token the browser-side checkout needs. Returned to the
   * caller only: it is a short-lived credential for one attempt and is not
   * stored, so a database leak never hands over live payment sessions.
   */
  clientSecret: string | null;
  /** Browser-side publishable key; safe to expose, never the secret key. */
  publicKey: string | null;
  /** Provider-side id for this attempt (Paymob: the intention id). */
  providerRef: string;
  /** Provider-side order id, when the gateway has one (Paymob: `io_…`). */
  paymobOrderId?: string | null;
}

export interface PaymentProvider {
  readonly name: string;
  /** True when credentials are configured; false keeps the attempt unstarted. */
  isConfigured(): boolean;
  startPayment(input: StartPaymentInput): Promise<StartPaymentResult>;
}
