# Paymob Integration (Unified Checkout / Intention API)

How online payments are wired, how to run them against a sandbox, and the safety guarantees the
code enforces. The one rule everything else follows from: **a payment is trusted only from Paymob's
signed callback** — never from the browser, never from a redirect, never from a client message.

Phase 1 (this document) is the intention, the callback and the status read. Abandoned-attempt
expiry policy, retry guidance and the admin-facing manual-refund flag are Phase 2, to be designed
after one live payment has been observed.

Every Paymob-specific statement below was read from first-party material — Paymob's own API
documentation and the official Postman collection — not from memory. Where a source was silent, the
text says so.

## Environment variables

| Variable                | Default                       | Purpose                                                                                                              |
| ----------------------- | ----------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `PAYMOB_SECRET_KEY`     | `''` (must be set)            | Server API key, sent as `Authorization: Token <key>` on the intention request. Never leaves the backend.              |
| `PAYMOB_PUBLIC_KEY`     | `''` (must be set)            | Browser-side key placed in the hosted checkout URL. Not a secret, but must be the pair of the secret key.             |
| `PAYMOB_INTEGRATION_ID` | `''` (must be set)            | Card/wallet integration id(s), **comma-separated** (`4405,4406`). At least one entry must be a positive integer.     |
| `PAYMOB_HMAC_SECRET`    | `''` (must be set)            | The "Transaction Processed" secret from the dashboard. Used as-is (not base64-decoded) as the HMAC-SHA512 key.        |
| `PAYMOB_BASE_URL`       | `https://accept.paymob.com`   | API and checkout host. Sandbox and production share this host and differ only by credentials.                         |
| `APP_URL`               | `''` (must be set)            | Public origin of this backend. Builds `notification_url` (the callback) and `redirection_url` in every intention.     |
| `PAYMENT_PROVIDER`      | `paymob`                      | `paymob` or `mock`. `mock` is honoured only outside production and performs no network I/O.                           |
| `FRONTEND_URL`          | `http://localhost:5173`       | Where the mock double sends its checkout link; the real flow lands on Paymob's hosted page instead.                    |

The obsolete legacy variables `PAYMOB_API_KEY` and `PAYMOB_SHOP_ID` are gone: the intention API
needs neither an auth-token exchange nor a shop id.

### Boot-time validation

`src/config/payment-env.ts` runs once in `main.ts`, before the app is created, and refuses to start
when the real gateway is selected without usable credentials. It names variables and never prints
their values. The check is skipped for `PAYMENT_PROVIDER=mock` and for `NODE_ENV=test` — the schema
stays permissive so a clone without Paymob access, and every unit suite, still boots.

`PAYMOB_BASE_URL` is never required (it has a working default); an empty `PAYMOB_INTEGRATION_ID`, a
non-numeric one, or an `APP_URL` that is not an `http(s)` URL all fail the check, because each would
otherwise surface as an opaque provider-side error on the customer's first payment attempt.

## Flow

1. **Place the order** (`POST /api/v1/checkout`) — unchanged. The order row and its stock
   reservation commit first; nothing about the gateway can corrupt an order.
2. **Start an attempt** (`POST /api/v1/payments/paymob/create`, body `{ orderId }`) — creates one
   `Payment` attempt row, calls `POST /v1/intention/`, and returns the checkout URL plus the
   client secret the hosted page needs. Money is read from the order row; the body carries no amount
   and an extra field is a `400`, not a dropped key.
3. **The customer pays** on `https://accept.paymob.com/unifiedcheckout/?publicKey=…&clientSecret=…`.
   The backend is not involved in this step and cannot see the card data.
4. **Paymob calls** `POST {APP_URL}/api/v1/payments/paymob/webhook?hmac=…` — the only thing that can
   mark an order paid.
5. **The storefront polls** `GET /api/v1/payments/paymob/status/:orderId` to decide what to show. A
   landing page is display-only by design: there is no `return` route and no browser-side authority.

### The gateway call is never inside a database transaction

`startAttempt` runs as three steps, because Prisma's interactive transactions default to a 5 s
timeout and the Supabase pooler allows 5 connections:

- **Tx1** — `SELECT "id" FROM "Order" WHERE "id" = $1 FOR UPDATE`, close any `PENDING` attempt as
  `FAILED / SUPERSEDED`, insert the new `PENDING` row, commit.
- **Gateway** — outside every transaction, so a slow Paymob reply holds no connection and cannot hit
  the transaction timeout.
- **Tx2** — stamp `providerRef` (intention id) and `paymobOrderId`; or, if the call threw, mark the
  attempt `FAILED / PROVIDER_START_FAILED` and rethrow.

The row lock is what prevents two simultaneous "pay now" clicks from both leaving a live attempt. A
partial unique index would express the same invariant more declaratively, but Prisma cannot generate
one and its `migrate diff` would fight it afterwards.

### Attempt rows

Each `create` mints a **new** `Payment` row and sends its own `id` as Paymob's `special_reference`,
which comes back as `obj.order.merchant_order_id`. One row per attempt means an abandoned checkout
that pays late still lands on the row it belongs to, instead of being merged into a retry.

| Column                | Meaning                                                            | Nullable because                                             |
| --------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------- |
| `providerRef`         | The **intention id** Paymob returned                               | the row is inserted `PENDING` before Paymob has answered       |
| `paymobOrderId`       | Paymob's own order id (`obj.order.id`)                             | it only exists once the intention exists                       |
| `paymobTransactionId` | Paymob's transaction id — the **idempotency key**, `@unique`       | it is only ever written by a callback                          |

## The intention request

`POST {PAYMOB_BASE_URL}/v1/intention/` with `Authorization: Token <PAYMOB_SECRET_KEY>`. Fields this
integration sends, each verified against Paymob's material:

- `amount_cents` / `currency` (`EGP`) / `payment_methods` — **a flat array of integers**
  (`[4405]`). The legacy `{"payment_methods": [{"integration_id": 4405}]}` shape is the payment-key
  form and the intention endpoint answers *Integration ID/Name does not exist* for it.
- `billing_data` — see the billing rules below.
- `special_reference` — our `Payment.id`, unique per transaction.
- `extras` — `{ paymentId, orderId }`, echoed back at `obj.payment_key_claims.extra` as a second
  routing channel.
- `notification_url` / `redirection_url` — built from `APP_URL`.
- `items` — `[{ name, amount }]`; the name is truncated to 50 characters, the documented cap.
- `merchant_order_id` — the order number.
- `is_capture` `true`, `is_auth` `false`, `is_three_d_secure` `false`.
- `expiration` — **confirmed to exist** on the intention API (seconds, default and maximum
  `3110400`), so it is kept and clamped to 60 … 3 110 400 from the order's remaining window.

The response's `intention_order_id` may be a **number** (Paymob's sample shows `399862108`); it is
coerced with the same helper as every other id so it still matches `obj.order.id` on the callback.

## Webhook signature

`PaymobHmacService.verify` computes **HMAC-SHA512** over the **concatenated values** of these 20
transaction fields, in this documented order, with no separator:

```
amount_cents, created_at, currency, error_occured, has_parent_transaction, id,
integration_id, is_3d_secure, is_auth, is_capture, is_refunded, is_standalone_payment,
is_voided, order.id, owner, pending, source_data.pan, source_data.sub_type,
source_data.type, success
```

- The signature arrives as the **`hmac` query parameter** on the delivery URL, not in the body. A
  signature inside the body is ignored, so a caller cannot supply its own.
- It is verified against a `timingSafeEqual` comparison. Signing `JSON.stringify(body)` or the raw
  request bytes verifies nothing — Paymob signs values, so `rawBody` is not used for this route.
- Booleans are signed as `true`/`false` and numbers in plain form; reformatting a date or rounding a
  amount breaks the match.
- **Exactly how each value is written** (the thing to check first if the very first live delivery is
  rejected): a path that is missing at any level (`order` itself absent, `source_data` absent), a
  value that is `null`, and an object/array sitting in a signed slot are all treated as **absent**;
  a string is used verbatim with no trimming; a boolean becomes `true`/`false`; a number becomes
  plain decimal (`25000`, never `2.5e4`); and an absent field is then written as `"null"` on the
  first candidate and `""` on the second. A wallet payment with no `source_data` is therefore
  compared as `…+owner+pending+null+null+null+success` — or with the three gaps empty, depending on
  which candidate matched.
- **The signature is never logged.** It travels in the query string, and Express' `request.url`
  contains the query string, so both the access log (`logging.interceptor.ts`) and the error filter
  (`all-exceptions.filter.ts`) log the path only, stripped at the `?`. A log file must not become a
  archive of live signatures.
- **Where the sources disagree:** how a field that is `null`/absent is written is not documented, and
  language defaults differ (`String(null)` is `"null"`, PHP/Ruby emit `""`). Both readings are tried;
  whichever matched is reported in the non-production diagnostics, so the first live delivery settles
  the question instead of a guess. A signature that matches neither is rejected.
- **Diagnostics in non-production only.** On a mismatch the log lists the signed field *names* that
  were present and absent. Values, the signature and the secret are never logged: the payload carries
  a masked card number and customer profile data, and the signature is exactly what an attacker would
  need to forge a confirmation. The delivery is still rejected.

## Routing a delivery to an attempt

Three channels are tried in order, because they are not all populated for every payment method:

1. `obj.order.merchant_order_id` — the designed channel (`special_reference` = our `Payment.id`).
2. `obj.payment_key_claims.extra.paymentId` — the `extras` echo.
3. `paymobOrderId` lookup — Paymob's own order id.

A value that is not a well-formed uuid is never sent to a `uuid` column: it cannot turn into a `500`
that the gateway retries forever. Verified deliveries that route to nothing are logged and dropped.

## Answers the callback can get

The route returns **200** for every verified delivery — including the refusals — because it creates
nothing for the caller and a non-200 makes Paymob retry a delivery that has already been decided.
Refusals are data, not errors.

| Situation                                            | Answer                                                       | Effect on state                                                                 |
| ---------------------------------------------------- | ------------------------------------------------------------ | -------------------------------------------------------------------------------- |
| Signature missing, malformed or wrong                | `401 PAYMENT_SIGNATURE_INVALID`                              | none; the order is not even looked up                                             |
| `PAYMOB_HMAC_SECRET` not configured                  | `503 PAYMENT_PROVIDER_UNAVAILABLE`                           | none                                                                              |
| Verified but addresses no known attempt              | `200 { handled: false, reason: "ORDER_NOT_FOUND" }`          | none, logged                                                                      |
| Delivery for a cash-on-delivery order                | `200 { handled: false, reason: "PAYMENT_METHOD_MISMATCH" }`  | none, audited `WEBHOOK_REJECTED`                                                  |
| `pending: true` (non-final)                          | `200 { handled: false, reason: "PENDING" }`                  | **nothing at all** — the transaction id is deliberately not consumed             |
| `success: false` / `error_occured: true`             | `200 { handled: true, reason: "PAYMENT_FAILED" }`            | attempt row → `FAILED / PROVIDER_REPORTED_FAILURE`; order stays payable           |
| `is_voided` / `is_refunded`                          | `200 { handled: true, reason: "REVERSED" }`                  | a confirmed `PAID` row is **never** rewritten; audited `PAYMENT_REVERSAL_NOTICE`  |
| Amount ≠ order total, or unreadable amount           | `200 { handled: false, reason: "AMOUNT_MISMATCH" / "MALFORMED_AMOUNT" }` | stays `PENDING`; transaction id + reason stored, audit `PAYMENT_REVIEW_REQUIRED`, `logger.error` |
| Currency ≠ order currency                            | `200 { handled: false, reason: "CURRENCY_MISMATCH" }`        | as above (Paymob's numeric currency id `832` is recognised as `EGP`)              |
| Success, unpaid order still `AWAITING_PAYMENT`       | `200 { handled: true, reason: "PAID" }`                      | order → `PAID` → `PREPARING` via `OrderStatusService`; attempt row revived if needed, and a revival also writes audit `PAYMENT_ATTEMPT_REVIVED` with the state it was found in |
| Same transaction id again                            | `200 { handled: true, reason: "DUPLICATE" }`                 | none                                                                              |
| A different successful transaction, order already paid | `200 { handled: true, reason: "DOUBLE_PAID" }`             | extra `PAID` row kept, audit `DOUBLE_PAYMENT_REVIEW`, `logger.error` — flagged for manual refund (flag itself is Phase 2) |
| Success arrives while the order has moved on         | `200 { handled: false, reason: "ORDER_NOT_PAYABLE" }`        | order status is not reopened; audit `PAYMENT_AFTER_ORDER_MOVE`                     |

A mismatch is never resolved automatically in either direction: marking it `PAID` invents a
settlement, marking it `FAILED` throws away money that arrived. Both answers are wrong, so a human
gets a complete record.

## Idempotency

Two independent keys, because they protect different invariants:

1. `Payment.paymobTransactionId` is **unique**, so the same provider transaction can never be
   applied twice — even under two concurrent deliveries of one retry burst.
2. The order flip is a **compare-and-set** (`paymentStatus = PENDING AND status = AWAITING_PAYMENT`),
   so two *different* transactions for one order cannot both confirm it.

A pending callback stores nothing, including the transaction id: consuming it there would make the
later final success look like a duplicate and the order would never be confirmed.

On success the order moves `AWAITING_PAYMENT → PREPARING` **only** through `OrderStatusService`
(stock dispatch lives there, not in payments). A rejected transition is rethrown — a 500 makes
Paymob retry, and a retried delivery hits the idempotency keys instead of double-applying.

`Payment.rawWebhook` keeps a **deep-sanitized** copy of the delivery: `auth_token`, `hmac`,
`payment_key`, `payment_key_token`, `client_secret` and `pan` are stripped at any nesting depth,
with the depth capped — the claims and card source data live *inside* `obj`, so a top-level strip
would have left credentials in a JSON column that admin endpoints read.

## Route-level HTTP rules

`POST /payments/paymob/webhook` is `@Public()`, `@SkipThrottle()`, `@HttpCode(200)` and takes **no
DTO body**. Throttling a callback turns a gateway retry into a `429` that Paymob reads as a failing
merchant. Bound to a DTO, the global strict `ValidationPipe` would answer `400` to the dozens of
fields this integration does not model — before the signature was checked. The DTO exists only as
`@ApiBody` documentation. `POST /payments/paymob/create` is rate limited at 10/minute per caller.

## Billing rules

`paymob-billing.ts` maps the order snapshot onto Paymob's `billing_data`, all covered by specs:

- `receiverName` splits on whitespace: two-or-more words → first/last; **a single word becomes
  `first_name` with `last_name = "NA"`**. Names are truncated to 50 characters.
- `country = "EGY"`. Paymob's own worked example sends the three-letter form, which is the
  documented exception to the approved `"EG"` default. This is the field most likely to need a
  live-test correction, and it is called out in `DECISIONS.md`.
- `apartment`, `floor`, `building`, `city` are sent as `""` where the order has no value, because the
  docs list them as optional. **Not verified:** whether Paymob rejects `""` — switch those to `"NA"`
  if a live intention answers accordingly.
- `state` comes from `governorate`; `email` from the account, falling back to the order's guest
  email; a 400 from this mapper names the offending field (`receiver name`, `email address`,
  `phone number`).
- **Phone numbers are normalised and validated, never passed through.** Local `01xxxxxxxxx` becomes
  `+201xxxxxxxxx`; numbers already written in `+20` form are validated too and rejected when invalid
  (`+2012345`, `+209999999999`, `+20 0000 00000`). Landlines are refused.

## Testing locally, without credentials

`PAYMENT_PROVIDER=mock` activates `MockPaymentProvider`: no network I/O, no card data, and it cannot
mark anything paid — it only answers with a fake checkout URL so the whole lifecycle (intention row
→ pending payment → signed callback → transition → stock dispatch) can be exercised end to end. It
refuses to enable when `NODE_ENV=production` **or** `IS_PROD=true`; a deployment that leaves the
variable set falls back to the real Paymob provider, which reports `NOT_STARTED` rather than
inventing a payment.

The e2e suite (`test/payments.e2e-spec.ts`) uses exactly this, and signs its own callbacks with an
independent implementation of the 20-field contract so field order is tested rather than assumed.

## Testing against the real sandbox

1. Put sandbox credentials in `.env` (`PAYMOB_SECRET_KEY`, `PAYMOB_PUBLIC_KEY`,
   `PAYMOB_INTEGRATION_ID`, `PAYMOB_HMAC_SECRET` — the dashboard shows the HMAC secret
   base64-encoded; use the value as displayed) and `APP_URL=https://<your-tunnel>`.
2. Expose the app on a public HTTPS origin and make `APP_URL` equal to that origin — otherwise
   Paymob cannot reach `notification_url`, and the order will pay on the gateway while staying
   unpaid here. A Cloudflare quick tunnel needs no account and no named domain:
   `cloudflared tunnel --url http://localhost:3000` prints an `https://<random>.trycloudflare.com`
   origin to use as `APP_URL` (ngrok works the same way with `ngrok http 3000`). The API prefix is
   part of the path Paymob calls, so `APP_URL` itself stops at the origin: the notification URL
   built from it is `https://<tunnel>/api/v1/payments/paymob/webhook`.
3. Place an order with `paymentMethod: ONLINE`, call `POST /payments/paymob/create`, open the
   returned `checkoutUrl`.
4. Pay with Paymob's published test card (`5123456789012346`, expiry `12`/`25`, any CVV) or the test
   wallet (`01010101010`, MPin `123456`, OTP `123456`).
5. Watch for the callback: the order should move to `PREPARING`, the attempt row to `PAID`, and
   `GET /payments/paymob/status/:orderId` should show both. If the signature is rejected, the
   non-production log lists the field names and how the absent ones had to be written — that message
   is the tool for settling the `null` question against a real delivery.

To replay a captured delivery, sign the 20 values with `PaymobHmacService.signForTesting` (tooling
only — inbound deliveries are never signed by the application) and POST it with `?hmac=`.

## What is NOT claimed as tested

**No live Paymob call has ever been made from this environment**: no intention, no callback, no
sandbox card. What is covered:

- Unit suites (270 cases over 24 suites, all passing) over the decision tree: the transaction/gateway ordering, the
  signature contract including field order and both `null` readings, every row of the answer table
  above, routing fallbacks, sanitization, billing and phone rules, provider request shape, and
  boot-time configuration validation.
- `test/payments.e2e-spec.ts` is **written and typechecked but never executed here**: it truncates
  every table and `TEST_DATABASE_URL` is not set in this environment. It is the script to run
  against a throwaway database.
- The migration `20261101142930_paymob_unified_checkout` is **generated and not applied** (see
  `VERIFICATION.md`). Until it is applied, the Prisma client selects columns that do not exist yet,
  so a live payment cannot be tested — the two are ordered deliberately, SQL first, then approval,
  then `migrate deploy`.
