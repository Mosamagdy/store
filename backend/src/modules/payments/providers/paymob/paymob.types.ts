/**
 * Typing for the Paymob Unified Checkout (Intention) API and its Transaction
 * Processed callback.
 *
 * Values stay `unknown` wherever Paymob is inconsistent about number vs string:
 * every reader coerces explicitly instead of trusting the shape, because a
 * callback that says `success: "true"` must not be read as falsy.
 */

/** Currency code the gateway expects for Egypt. */
export const PAYMOB_CURRENCY = 'EGP';

/**
 * Paymob's internal currency ids, as they appear in callback payloads.
 * `currency` is documented as the code (`"EGP"`) in the sample transaction
 * object, but callbacks have also been seen carrying the numeric id, and 832 is
 * the id Paymob uses for the Egyptian pound in its own callback samples.
 * Anything not listed here is treated as an unverifiable currency and sent to
 * review rather than guessed at.
 */
export const PAYMOB_CURRENCY_IDS: Readonly<Record<string, string>> = {
  '832': 'EGP',
};

/**
 * POST {base}/v1/intention/ — the only server-to-server call this integration
 * makes. Field names are exactly what the API documents; `amount` is in the
 * currency's minor unit (piastres), which matches our integer-cent columns.
 */
export interface PaymobIntentionRequest {
  amount: number;
  currency: string;
  /**
   * Integration ids as plain integers — Paymob's own collection is explicit
   * ("Enter your integration ID as an Integer", `"payment_methods": [12345]`).
   * Wrapping them in `{integration_id: …}` objects is the shape of the legacy
   * payment-key API and the intention endpoint answers 404 for it.
   */
  payment_methods: number[];
  /**
   * Optional, but when present each item's `amount` must sum to the intention
   * amount or the API answers 406 `unmatched_item_prices`. We send one
   * aggregated line so the sum cannot drift from the order total.
   */
  items?: { name: string; amount: number }[];
  billing_data: PaymobBillingData;
  /**
   * Our own `Payment.id`. Delivered back as `obj.order.merchant_order_id`, so
   * the callback can be matched to the exact attempt it belongs to.
   */
  special_reference: string;
  /** Free-form claims echoed back at `obj.payment_key_claims.extra`. */
  extras: Record<string, string>;
  notification_url: string;
  redirection_url: string;
  /** Seconds until the intention expires; max and default 3110400. */
  expiration?: number;
}

/**
 * Paymob requires these four; the rest are optional and may be empty strings.
 * `phone_number` accepts the international format, `email` a real address.
 */
export interface PaymobBillingData {
  first_name: string;
  last_name: string;
  email: string;
  phone_number: string;
  apartment: string;
  street: string;
  building: string;
  floor: string;
  city: string;
  state: string;
  country: string;
}

export interface PaymobIntentionResponse {
  /** `pi_test_…` / `pi_live_…` — identifies the intention. */
  id: string;
  /**
   * Paymob's order id for the intention. The documented sample returns a bare
   * NUMBER (`399862108`), so every reader of this field coerces to string.
   */
  intention_order_id?: string | number;
  /** `egy_csk_test_…` — handed to the browser to open the checkout. */
  client_secret?: string;
  created?: string;
  expiration?: string;
}

/** Nested card/wallet details; absent on non-card payment methods. */
export interface PaymobTransactionSourceData {
  pan?: unknown;
  sub_type?: unknown;
  type?: unknown;
  [key: string]: unknown;
}

export interface PaymobTransactionOrder {
  id?: unknown;
  merchant_order_id?: unknown;
  [key: string]: unknown;
}

export interface PaymobTransactionClaims {
  extra?: unknown;
  amount_cents?: unknown;
  currency?: unknown;
  [key: string]: unknown;
}

/**
 * The transaction object the callback delivers at `obj`.
 *
 * `amount_cents` is a STRING in real deliveries, `success`/`pending`/
 * `error_occured` are booleans, and the ids arrive as numbers — all of them are
 * therefore `unknown` and read through coercing helpers.
 */
export interface PaymobTransactionObject {
  id?: unknown;
  amount_cents?: unknown;
  currency?: unknown;
  created_at?: unknown;
  error_occured?: unknown;
  has_parent_transaction?: unknown;
  integration_id?: unknown;
  is_3d_secure?: unknown;
  is_auth?: unknown;
  is_capture?: unknown;
  is_refunded?: unknown;
  is_standalone_payment?: unknown;
  is_voided?: unknown;
  is_processed?: unknown;
  owner?: unknown;
  pending?: unknown;
  success?: unknown;
  source?: unknown;
  source_data?: PaymobTransactionSourceData;
  order?: PaymobTransactionOrder;
  payment_key_claims?: PaymobTransactionClaims;
  [key: string]: unknown;
}

/** POST body of the Transaction Processed callback. */
export interface PaymobTransactionCallback {
  obj?: PaymobTransactionObject;
  [key: string]: unknown;
}

/**
 * The exact fields — and only these, in this exact order — whose stringified
 * values are concatenated (no separator) to form the HMAC-SHA512 payload of a
 * Transaction Processed callback. Nested keys use dot paths.
 *
 * Order is part of the protocol, not a stylistic choice: a permutation of the
 * same values produces a different signature, and verification fails silently
 * for every single payment.
 */
export const PAYMOB_HMAC_FIELDS = [
  'amount_cents',
  'created_at',
  'currency',
  'error_occured',
  'has_parent_transaction',
  'id',
  'integration_id',
  'is_3d_secure',
  'is_auth',
  'is_capture',
  'is_refunded',
  'is_standalone_payment',
  'is_voided',
  'order.id',
  'owner',
  'pending',
  'source_data.pan',
  'source_data.sub_type',
  'source_data.type',
  'success',
] as const;

export type PaymobHmacField = (typeof PAYMOB_HMAC_FIELDS)[number];

/**
 * Request-shaped keys that must never be persisted or logged. The callback also
 * carries a masked PAN and the customer's profile id; nothing in here is needed
 * for reconciliation, and one leak of a full `pan` would put us in PCI scope.
 */
export const PAYMOB_SENSITIVE_FIELDS = [
  'auth_token',
  'hmac',
  'payment_key',
  'payment_key_token',
  'client_secret',
  'pan',
] as const;
