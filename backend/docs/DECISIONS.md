# Decisions & assumptions

This is the running record of the choices made while building the Elixir Labs backend,
including every place where the specification was silent and I had to pick a behaviour.
Each entry states the decision, the reason, and what was rejected — so a reviewer can
disagree with a specific point instead of re-deriving the whole design.

---

## 1. Environment & data layer

### Supabase Postgres through the session-mode pooler, with `DIRECT_URL` as a migration alias

Verified against the live server (see the reachability probes below and "Supabase connection setup"
in the README): both `DATABASE_URL` and `DIRECT_URL` point at the **session-mode shared pooler**,
`aws-0-eu-west-1.pooler.supabase.com:5432`, with the pooler login `postgres.<project-ref>`.
Session mode is what the app needs: it supports interactive `$transaction` (checkout, order
creation, stock moves) _and_ DDL, so `migrate`/`db push`/`db pull` work on the same endpoint.
`DATABASE_URL` carries `?connection_limit=5`; `DIRECT_URL` is the same endpoint without params, so
Prisma's schema-introspection/migration path never inherits the runtime pool cap.

The direct host, `db.<project-ref>.supabase.co:5432`, is **not usable from this environment**: the
name returns no `A` record (only `AAAA`), so `getaddrinfo` fails with `ENOTFOUND` and Prisma reports
`P1001 Can't reach database server`. That is an IPv4/IPv6 configuration matter in the Supabase
project (or a purely IPv4 network), not a connection-string typo.

`PrismaService` constructs the client with no `datasources` override at all — the URLs come from the
schema's `env()` lookups, so `.env` is the single place they exist. Only the test harness overrides
the URL, and it sets `process.env.DIRECT_URL` alongside the override, because the constructor
accepts **only** `{ url }` under `datasources` (verified: adding `directUrl` there throws
`PrismaClientConstructorValidationError`).

**Rejected:** `:6543` + `?pgbouncer=true` (transaction mode) as the app URL — the pooler then
refuses the interactive transactions the money-critical paths are built on; hardcoding a URL in
`PrismaService` (a second source of truth that would outlive a `.env` change); inventing a
second password for `DIRECT_URL` (the stale placeholder in `.env` was the direct host's and could
not be verified, so it was replaced by the one credential that is actually supplied).

### Datasource name kept as `db`

`datasources: { db: { ... } }` is what `test/setup/db.ts` and `PrismaClientOptions` overrides
address. Renaming it would break those two override sites for no functional gain.

### Pooler connection strings are validated at boot

`src/config/env.validation.ts` rejects two configurations that otherwise surface as a misleading
`P1000 Authentication failed`: a pooler username without the `postgres.<project-ref>` suffix, and
port `6543` (transaction mode) without `?pgbouncer=true`. Both rules apply to `DATABASE_URL` and,
when set, to `DIRECT_URL`; non-Supabase hosts (local Postgres in tests) are unaffected.

**Rejected:** leaving these to fail at first query — the server re-maps the pooler login onto role
`postgres`, so the error names a username the operator never typed and sends them looking at the
wrong field. A boot-time message names the actual defect.

### No `@@map()` — table names equal model names

`Order`, `OrderItem`, `StockChange`, `RefreshToken` are quoted as-is in raw SQL (`TRUNCATE`,
seed `upsert`s). Adding maps later would require touching every raw-SQL string; model names
already read well and Prisma's implicit camel→snake conversion does not apply to Postgres here.

### Schema-level CHECK constraints for stock invariants

Business rules are not trusted to application code alone:
`availableStock >= 0`, `reservedStock >= 0`, `totalStock = availableStock + reservedStock` are
enforced by the database, so a race or a bug in a future code path fails loudly with a
constraint violation instead of producing negative stock.

**Rejected:** application-only validation (overselling possible under concurrency);
`SELECT … FOR UPDATE` around every stock write (a counter update plus a ledger insert in one
transaction with a `WHERE availableStock >= n` guard is cheaper and equally safe).

### Money is an integer, never a float

All amounts are stored and exchanged as **integer piastres** in fields suffixed `…Cents`
(`basePriceCents`, `subtotalCents`, `totalCents`, `discountAmountCents`, `shippingCents`).
`common/utils/money.util.ts` owns the only rounding rule (percentage discounts round **half up**
to the nearest piastre and are clamped to the line subtotal). Egyptian pounds exist in the schema
only as admin-entered _display_ settings, never in a calculation path.

**Rejected:** `Decimal` columns (Prisma's decimal support on Postgres needs extra mapping and
still invites float conversion in JSON); float pounds (a 0.01 EGP error is a whole piastre).

### Append-only stock ledger

`StockChange` rows are inserts only — no update, no delete — and every quantity movement in the
system writes one with a `reasonCode`. Current counters live on `Product` for fast reads, and the
ledger is the audit trail that lets those counters be recomputed and reconciled.

`quantityDelta` is documented as _inhabiting `availableStock`_ (+in / -out), which is why a
`DISPATCH` row carries `0`: dispatching moves units out of `reservedStock` and out of `totalStock`
without touching `availableStock`, so there is no available-side delta to record. The dispatched
quantity is recoverable from the linked order item. This looks like a bug the first time the ledger
is read as "delta on total", so it is stated here rather than changed: `stock-reservation.service.spec.ts`
asserts the zero, and the inventory verification reconciles `SUM(quantityDelta) = availableStock`
for a product created at zero stock (P9C: 12 rows, `ADJUST 1 / RESERVE 5 / RELEASE 4 / DISPATCH 1 /
RETURN 1`, deltas summing to the shelf).

### Config factories must supply the schema's own defaults

`env.validation.ts` marks `CORS_ORIGINS`, `API_PREFIX`, `FRONTEND_URL`, `PAYMOB_BASE_URL`,
`PAYMENT_PROVIDER`, `UPLOAD_DIR` and friends as `.default(...)`, i.e. optional. But the factories in
`configuration.ts` read `process.env` directly, and a variable the operator never set is simply
absent there — a default the validator invented is invisible to them. `corsOrigins:
env.CORS_ORIGINS.split(',')` therefore threw `TypeError: Cannot read properties of undefined` on the
way to `undefined.split`, and the Paymob factory did the same on `.replace(/\/+$/, '')`. Reproduced
against the built `dist/` output with the variables stripped (`.tmp-cfgcrash.cjs`), while
`envSchema.safeParse` accepted the exact same environment and happily produced its defaults — the two
layers disagreed about who owns the fallback.

The defaults are now declared once as `envDefaults` in `env.validation.ts`, referenced by both the
schema and the factories, so they cannot drift apart; `toStr`/`toCsv` apply them at read time. Fixing
the crash also exposed a second, quieter bug in the same file: `Number('') === 0`, so an empty
numeric variable became port 0 and `expiresIn: 0` — a token that is already expired when it is
minted. `toNum` now treats `''`, whitespace and `null` as unset and falls back, which is what the
sibling spec has always been named for.

**Severity, honestly:** this was not a production boot crash. `ConfigModule`'s
`assignVariablesToProcess` copies the validated object (defaults included, numbers and booleans
stringified) into `process.env` before the `load` factories run, so a normal `npm run start` never
hit it — proven by driving the real `ConfigModule.forRoot({ envFilePath: [], validate, load })` with
a stripped environment (`.tmp-cfginject.cjs`). What it is, is a latent crash for every caller outside
that sequence: the repository's own specs (three of them were failing on exactly this line once the
runner started working) and any future CLI, job or test double that calls a factory directly. A
config layer that only works when one specific library has primed `process.env` first is the
defect.

**Rejected:** reading the validated object instead of `process.env` (that inverts the dependency —
the factories would need the validator's output plumbed through every caller, and `@nestjs/config`
passes `process.env` to `load` by design), and making `CORS_ORIGINS`/`PAYMOB_BASE_URL` required in
the schema (the spec documents them as optional with defaults, and a fresh clone with no `.env`
would then refuse to boot for no reason).

---

## 2. Money-critical write paths

### One mutator per invariant

- Stock changes only through `StockReservationService` (reserve/release/dispatch/return) and
  `InventoryService.adjust` (admin corrections). No controller or other service writes a stock
  column.
- Order status changes only through `OrderStatusService`, which validates the transition,
  applies the declared stock effect, and writes the audit entry inside the same transaction.

**Rejected:** a status field that admins can `PATCH` directly (would let `DELIVERED → AWAITING_PAYMENT`
re-open a fulfilled order and double-count stock).

### State machine is a pure module

`order-state-machine.service.ts` exports `ALLOWED_TRANSITIONS`, `canTransition`, `isTerminal` and
`stockEffectFor` as **pure functions with no Nest or Prisma dependency**, so both the service and
the unit tests read one source of truth:

```
AWAITING_PAYMENT ─▶ PREPARING ─▶ SHIPPING ─▶ DELIVERED ─▶ REFUNDED
      │                │            │
      └────────────────┴────────────┴──▶ CANCELLED
```

`stockEffectFor()` only _declares_ intent (`DISPATCH` / `RELEASE` / `RETURN` / `NONE`); the state
machine never touches the database. Cancelling before dispatch releases reservations, cancelling
after dispatch returns sold units, and refunds always return units — which is why
`AWAITING_PAYMENT → CANCELLED` is `RELEASE` while `SHIPPING → CANCELLED` is `RETURN`.

**Deliberate limitation:** `CANCELLED` and `REFUNDED` are terminal — a cancelled order is never
revived; the customer places a new one. That keeps stock effects monotonic and reversible-free.

### The transition owns the money rows that the order leaves behind

A cancelled or refunded order must not keep an open payment intention. `applyPaymentEffect`
therefore flips every `PENDING` `Payment` row of the order to `FAILED` with
`failureReason = ORDER_CANCELLED` / `ORDER_REFUNDED` **inside the same transaction as the status
write**, so a gateway notification arriving later can only ever hit a closed row. The expiry job
that also does this is kept as a redundant backstop, not the guarantee — before this rule, a buyer
or admin cancelling inside the payment window left the intention open forever, and only orders that
_expired_ were closed. `ONLINE → PREPARING` (webhook-confirmed) touches no rows, and a COD accept
marks cash collected; nothing in the state machine ever invents a `PAID` row for money it has not
seen: an admin forcing an unpaid online order forward leaves `paymentStatus = PENDING`.

### Late money on a dead order is kept, not hidden

If a webhook confirms an order the expiry job already cancelled, the payment row is still marked
`PAID` (the money is the truth) and the status transition then throws
`409 INVALID_STATUS_TRANSITION` — the order stays `CANCELLED` and the discrepancy is reconciled
manually. The identical retry from the gateway returns `200 { handled: true, reason: DUPLICATE }`,
so the retry loop terminates without a second effect.

### Shipping zones gate address corrections, not only checkout

`ShippingService.resolve()` has always refused a governorate with no **active** zone, which is what
checkout goes through. The address-correction routes (`PATCH /orders/:id/address`,
`PATCH /admin/orders/:id/address`) rewrite the denormalised `governorate` column that admin filters
and the shipping label read, so they now call the same gate through `assertUsable()` before any
write. A refused correction changes nothing at all — the column, the snapshot and `updatedAt` stay
as they were. Consequence: a governorate that is deactivated after an order was placed still points
at that order (verified: the historical row `EX-00055`, left by an earlier probe as `atlantis` while
the order was already `SHIPPING`, cannot be corrected through the API any more — the edit window is
closed, which is the intended behaviour).

### Public tracking covers account orders too

`POST /orders/track` is keyed on the pair (order number, email). Account orders store the owner's
e-mail in `guestEmail`, so they are trackable publicly as well; the response carries receiver
name/phone, line items, totals and the timeline, and never the street address. This is treated as a
deliberate capability model (the email _is_ the secret) and is listed as a security-review item
rather than changed silently mid-lifecycle.

### A derived stock state is filtered in SQL, before pagination

`stockState` is computed from `status` + `availableStock` + `lowStockThreshold`, so Prisma cannot put
it in a `where` (it cannot compare two columns). `GET /admin/inventory?state=` used to filter the
returned page in memory, which broke two promises at once: `meta.total` came from `count()` over the
_unfiltered_ table (1 row returned, `total: 11`), and a page could hide a matching product. The state
is now resolved to an id set by `stock-state.query.ts` and folded into `where.id = { in: [...] }`, so
`findMany` and `count` describe the same set and paging is honest. The cost is one extra indexed
query per filtered list call; the alternative — caching a generated column — would need a migration.

**Rejected:** filtering after `take`, and `state: { not: 'DRAFT' }` as a stand-in for the caller's
`status` filter (it silently replaced an explicit `status=ARCHIVED`, so archived products showed up
under `LOW`, which they can never be).

### "Low stock" is each product's own threshold

`/admin/products?stockState=low` used `availableStock: { gt: 0, lte: 5 }` — a constant nobody chose.
An alert for a product whose `lowStockThreshold` is 40 never fired, and a product whose threshold is
2 shouted at 5. It now uses `productIdsBelowOwnThreshold()`, the same `> 0 AND <= lowStockThreshold`
rule `InventoryService.summary()` already used for its `lowStock` KPI, so the alert list and the KPI
cannot drift apart. Proven with a product holding 8 units against a threshold of 10 (invisible to the
old constant, listed by both paths now).

**Rejected:** reusing the same helper for the dashboard alert list — it deliberately excludes empty
shelves, which is right for "running low" and wrong for a dashboard, where an empty shelf is the most
urgent row.

### The dashboard asks the database which products are low

`GET /admin/dashboard` kept its own `LOW_STOCK_SCAN_CEILING = 50` (`availableStock: { lte: 50 }`)
plus an in-memory `filter()` after `take: 20`. Both were wrong in the same direction: a LIVE product
sitting on 60 units against a threshold of 80 is low, and the constant said it wasn't — while
`InventoryService.summary()`'s `lowStock` KPI, `/admin/inventory?state=LOW` and
`/admin/products?stockState=low` all listed it in the same response cycle. That is a dashboard that
contradicts the three screens beside it. And because the filter ran _after_ `take`, a product could
vanish from the alert list purely because 20 other rows sorted ahead of it.

Now `productIdsAtOrBelowOwnThreshold()` decides the set in SQL, the page is `where.id = { in: lowIds }`
ordered emptiest-first, and `take: 20` is only a display cap applied to a set that is already correct.
Verified live against the bulk item the old code hid (`E2E-20261030-N`, 60/80 — listed, and the
returned set equals the SQL set), with the KPI agreement `lowStock 4 + outOfStock 3 == 7` checked in
the same probe (P10C 19/0).

**Rejected:** raising the ceiling to 100 (the bug is the constant, not its value — any fixed number
misclassifies a product whose threshold is above it), filtering after `take` with a larger `take`
(same hidden-row bug, just rarer), and computing the state in JS from all `LIVE` products (a
full-table read into memory for a number SQL can already answer, on the one endpoint admins poll).

### The dashboard period is a published bucket

`days` was typed `7 | 30 | 90`, documented in Swagger as that enum, and used as the cache-key
discriminator, while the DTO validated `@Min(7) @Max(90)`. `?days=14` answered **200** with a
14-day window — a figure the contract says cannot exist, silently creating a cache entry no type
admits to. The validator is now `@IsIn(PERIOD_DAYS)`, so anything outside the three buckets is
`400 VALIDATION_FAILED` like any other contract violation; `7`/`30`/`90` still answer 200 with
`periodDays` matching the request. Verified live: `14`, `45`, `1`, `91`, `0` and `abc` are all
refused (P10A/P10C).

**Rejected:** widening the enum to any integer 7-90 (that makes the cache key unbounded — every
distinct value is a new entry — and gives the frontend a knob with no product meaning), and clamping
`45 → 30` in the service (silently answering a different question than the one was asked is worse than
refusing).

### Dashboard money follows fulfilment, on the server's clock

Revenue counts `status IN (PREPARING, SHIPPING, DELIVERED)` created within `now − days·86 400 000`,
summing the stored `totalCents` with SQL aggregates — the amounts `PricingService` wrote, never
re-derived. `CANCELLED` and `REFUNDED` orders are excluded, and so are the line rows of a refunded
order in `topProducts`, which uses the same `paidWhere` through the `order` relation; a refund that
returned money must not still look like a sale. Verified against raw SQL on the live database:
`revenueCents 306000` from the API equals the SQL sum over the 8 qualifying orders (P10C).

"Today" is **local** midnight (`setHours(0,0,0,0)` on the server's clock, which is UTC+2 here), not
UTC midnight — an admin reading a dashboard interprets "today" in the timezone they are standing in.
The consequence is documented rather than hidden: the day boundary is
`2026-10-30T22:00Z`, which is a different instant from `2026-10-31T00:00Z`, so a UTC-based comparison
of `revenueTodayCents` disagrees with the API by design.

Results are cached in-process per period for `cache.dashboardTtlMs` (default 60 000 ms), and the
cached object carries the `generatedAt` of the query that produced it — a verification probe must wait
for a `generatedAt` that postdates its own marker before trusting a number, otherwise it re-reads a
stale snapshot and reports a phantom inconsistency.

**Rejected:** widening the day window to UTC midnight (the endpoint would then report yesterday for
the first two hours of the local day, which reads as broken to the person using it), and caching in
Redis (`REDIS_URL` is optional and unset here; an unshared TTL cache degrades to one extra query per
instance per minute, whereas a Redis dependency would make the endpoint fail on a service that the
spec calls optional).

### Heavy checkout bursts are answered with `SERVICE_BUSY`, never with a partial write

Against the hosted pooler one checkout transaction takes ~5 s, so a burst of 8 parallel placements
exceeds what the connection pool and the 10 s order-number retry budget can service. The measured
behaviour: 6 of 8 succeed (unique, contiguous order numbers), the rest answer
`503 SERVICE_BUSY / "Order placement is busy, please retry"`. That is the honest answer, not a
fallback: the transaction rolled back as a whole, so nothing was reserved, no order row exists and
the ledger is unchanged — which is exactly why the retry is safe. The 409 `INSUFFICIENT_STOCK` path
is a _different_ answer and is reserved for a shelf that really ran out (verified at 3-way
concurrency, where the database can serve every request: 5 units, 5 winners, 1 refusal, shelf 0,
never negative).

**Rejected:** raising the transaction timeout to make a probe's exact win-count come out (that hides
capacity behind a longer hang), and turning `SERVICE_BUSY` into `500 INTERNAL`, which would blame the
server for load and tell the client not to retry.

### Pricing is computed server-side, always

`PricingService` is the single source of truth for item price → line total → order total.
Checkout ignores _everything_ the client sends except identifiers
(`cartId`/items, address, coupon code, payment method): `ValidationPipe({ whitelist: true,
forbidNonWhitelisted: true })` means an unexpected `totalCents` in the body is a **400**, not a
silently-dropped field. Discounts, offers and coupons are re-evaluated at order creation, so a
price that changed between "view cart" and "place order" is caught and the order is priced fresh.

**Consequence:** no client-supplied amount is ever persisted. The order snapshot stores what the
server computed, and the payment session amount comes from the stored order, never from a request.

### Payments are server-validated and idempotent

- `PaymentProvider` is an interface; `PaymobProvider` implements the real gateway and
  `MockPaymentProvider` is a non-production double, so a second gateway is a new provider class
  rather than a rewrite of `PaymentsService`.
- The callback is `@Public()` and authenticated by an **HMAC-SHA512 over the concatenated _values_
  of the documented transaction fields**, delivered as the `hmac` query parameter — not over the
  request bytes and not over a re-serialized body. Paymob signs values, so reading `req.rawBody`
  would verify nothing; `timingSafeEqual` does the comparison.
- Confirmation is guarded twice: `Payment.paymobTransactionId` is **unique**, so one provider
  transaction can never be applied twice, and the order flip is a compare-and-set on
  `paymentStatus = PENDING AND status = AWAITING_PAYMENT`, so two different transactions for one
  order cannot both confirm it. The loser is recorded as a second `PAID` row and flagged for
  manual refund — money that arrived is never discarded.
- The callback amount/currency is compared against the order total. A mismatch is **not** marked
  `PAID` and **not** silently `FAILED`: the transaction id and a readable reason are stored, an
  audit row is written and a `logger.error` fires, because either auto-answer loses real money or
  invents a payment that did not happen.

**Verified against first-party material, then still unexercised:** the intention request shape,
the signed field list and order, the `?hmac=` delivery and the response fields were transcribed
from Paymob's own documentation and Postman collection (`docs/PAYMOB.md` lists each rule with its
source). No sandbox credentials exist in this environment, so no call has actually been made to
the gateway — the first live payment is the remaining proof.

### COD orders skip the payment module entirely

`PaymentMethod.COD` creates the order in `AWAITING_PAYMENT` with `PaymentStatus.PENDING` and no
provider session; `ONLINE` requires a started session before the transition to `PREPARING`.

---

## 3. Auth, authorization, HTTP surface

### Default-deny, with three opt-out mechanisms

`JwtAuthGuard` is bound as `APP_GUARD`, so **every route is authenticated unless** it is marked
`@Public()` (catalog, health, login/register, webhook, order tracking) or `@OptionalAuth()`
(cart/guest endpoints, which resolve a user when a token is present but never require one).
`RolesGuard` then enforces `@Roles(Role.ADMIN)`; an admin route without `@Roles` is treated as
denied rather than allowed.

### Guard order is explicit and load-bearing

`ThrottlerGuard → JwtAuthGuard → RolesGuard` (registration order in `AppModule`). Rate limiting
must run first so that brute-force attempts are answered before any DB/JWT work happens.

### Argon2id with a fixed, recorded parameter set

`type: argon2id, memoryCost: 19_456 KiB, timeCost: 2, parallelism: 1` — the same constants are
used in `prisma/seed/admin.seed.ts` and `test/setup/factories/user.factory.ts` so hashes created
by the seed and by tests verify under the app's verifier.

**Rejected:** bcrypt (argon2id is the current OWASP recommendation and is already a dependency);
`scrypt` via `node:crypto` (no per-request tuning and slower to upgrade safely).

### Refresh tokens: hashed, rotated, and family-revoked

`RefreshToken` rows store a **hash** (never the raw token) plus a family id. Rotation issues a new
token and marks the old one consumed; presenting a consumed token is treated as theft and revokes
the whole family, so the attacker's successor token dies too. Sessions are listed and
revocable per user (`GET/DELETE /me/sessions`).

**Rejected:** storing raw refresh tokens (a DB leak becomes immediate account takeover);
non-rotating long-lived refresh tokens (no way to detect replay).

### Guest carts are tokens, and the raw token is shown exactly once

A guest cart is created with a random token; only its hash is stored. The raw token is returned in
the response body **only on creation** (never from an `X-Cart-Token` header echo), and it is
merged into the account on login/`POST /auth/claim-account` instead of being discarded — a guest
who registers mid-session does not lose their basket.

### No privilege smuggling through DTOs

Registration accepts `{email, password, fullName}` only; `role` is not a DTO property and
`forbidNonWhitelisted` turns `"role":"ADMIN"` into a 400 (covered by `test/auth.e2e-spec.ts`).
`PATCH /me` cannot change `role` for the same reason — admins are promoted in the database.

### Uniform error and success envelopes

Every response is `{ data, meta }` (`ResponseEnvelopeInterceptor`) and every failure is
`{ error: { code, message, details?, requestId, statusCode } }` (`AllExceptionsFilter`), each with
a stable `ErrorCodes` value. Validation failures list per-field messages; `429` maps to
`ErrorCodes.THROTTLING` (a client-actionable condition, so it must not fall through to
`INTERNAL`); Prisma and driver errors are logged with the `requestId` and reported as a generic
`INTERNAL` — internal error strings never reach clients.

### A framework 4xx is never labelled INTERNAL

The filter names the codes it understands (`NOT_FOUND`, `FORBIDDEN`, `CONFLICT`, `THROTTLING`,
`BAD_REQUEST`, …) and leaves anything else at its default `code = INTERNAL`. That default is
correct for a 5xx but wrong for an unnamed **4xx**: `UnsupportedMediaTypeException` (415) and
`UnprocessableEntityException` (422) — which the upload service throws for "no file" and "content is
not a supported image" — reached clients as `statusCode: 415/422` paired with `code: INTERNAL` and a
message masked to "Internal server error". The status said _client error_; the code and the masked
message said _server fault_. A client branching on `code` (as this API documents) would treat a
deliberately rejected upload as a server bug and retry it, and the useful, app-authored reason was
hidden.

Any 4xx HttpException the named chain did not claim now gets `ErrorCodes.BAD_REQUEST`, and because
`exposeMessage` keys off `code !== INTERNAL` its real message is returned. The clause is bounded
below 500, so a genuine 5xx (thrown or unknown) still masks to `INTERNAL`. Live on `POST
/admin/uploads/image`: a text payload named `.jpg` answers `422 / BAD_REQUEST / "File content is not
a supported image"` and an empty body `415 / BAD_REQUEST` — the rejection throws before the driver,
so nothing is written (P11B 5/0).

**Rejected:** enumerating every 4xx status into its own code (the set is open-ended and the status
line already carries the precise meaning), and adding an `UNPROCESSABLE`/`UNSUPPORTED_MEDIA` code
(grows the branching contract clients must know for no extra signal over `BAD_REQUEST` + `statusCode`).

### Rate limits

Global 100 requests / 60 s per IP; `10 / 60 s` on `POST /orders/track` (the credential-check
endpoint, to blunt enumeration) and on `POST /payments/paymob/create`; **no throttle at all** on
`POST /payments/paymob/webhook` (`@SkipThrottle()`) — a rate-limited callback turns a gateway retry
into a `429` that Paymob reads as a failing merchant, so the HMAC is the only gate there. Per-route `@Throttle()` overrides the global bucket. The app registers the built-in
`ThrottlerGuard` as the first `APP_GUARD`, and `configureApp` sets `server.set('trust proxy', 1)`, so
`req.ip` (the key the guard tracks) is the client address the single trusted proxy hop supplies.
`ThrottlerBehindProxyGuard` — a subclass with its own leftmost-`X-Forwarded-For` tracker — exists in
`common/guards/` but is **not currently wired**; the built-in guard's default key plus `trust proxy 1`
already resolves the client behind the platform's proxy, so the subclass is redundant today. Throttling
itself is verified live: a sustained burst past `POST /orders/track`'s 10/min limit returns
`429 / THROTTLING` (P11A). The proxy-header key resolution is not exercised here — it only diverges
from a direct connection when a real front-end proxy sets the header, which this local target has none
of.

### Controllers are HTTP-only

Controllers bind routes, parse/validate DTOs, apply decorators, and call one service method.
No Prisma call, no business branch, no transaction lives in a controller — which is what makes
services unit-testable with a mocked `PrismaService`.

### Public reads never expose internal models

Every response goes through a mapper (`product-public.mapper.ts`, `order-view.mapper.ts`,
`offer-public.mapper.ts`, …). Raw Prisma objects are never returned: `passwordHash`, `tokenHash`,
cost/margin fields, `updatedAt` bookkeeping and soft-delete flags stay out of the API, and
`DRAFT`/`SCHEDULED` products are absent from the public catalog (404 by id **and** by slug).

### Pagination, filtering and search are standardized

`PaginationQueryDto` (`page` ≥ 1, `pageSize` capped) plus `PaginatedResponseDto` returning
`meta.total/page/pageSize/totalPages`. Search uses `mode: 'insensitive'` and trigrams are not
used — Postgres FTS extensions are not guaranteed on Supabase, so `contains` with an indexable
`startsWith` fast path is the safe default.

---

## 4. Domain modelling choices (spec gaps)

| Ambiguity                               | Decision                                                                                                                                                                                                                                                                                                                                                                                            |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Product identity                        | `slug` is unique; the public detail route accepts either via `ParseUuidOrSlugPipe` (`:idOrSlug`), so deep links from seeds and from the catalog both work.                                                                                                                                                                                                                                          |
| Order identity for guests               | Human `orderNumber` (`EX-00001`, sequential, padded) is the tracking handle; the UUID `id` is internal. Tracking requires order number **+** buyer email, so a guessed order number alone reveals nothing.                                                                                                                                                                                          |
| Price vs. discount vs. offer vs. coupon | `Product.basePriceCents` is the only stored price. Discount = time-boxed, automatic, product-scoped. Offer = cart-level rule (bundle/threshold) evaluated by `OfferEvaluatorService`. Coupon = customer-intent code, redeemed through `CouponRedemption`. `PricingService` applies them in that fixed order — product discount → offer → coupon — so the winner is deterministic and re-computable. |
| Stacked discounts                       | Cheapest-price-wins per product (one active discount per product at a time is enforced by validation, not by chance).                                                                                                                                                                                                                                                                               |
| Free shipping                           | Modelled as a setting + offer effect (`freeShipping`), never as a negative `shippingCents` — totals stay `>= 0` and checkable.                                                                                                                                                                                                                                                                      |
| Shipping cost                           | Comes from a `ShippingZone` per governorate (27 seeded), never hard-coded, and is re-priced at checkout against the address's zone.                                                                                                                                                                                                                                                                 |
| Cancellation window                     | `AWAITING_PAYMENT` orders expire via `expire-unpaid-orders.job` (a status transition through `OrderStatusService`, never a direct update), which also releases the reservations.                                                                                                                                                                                                                    |
| Stock semantics                         | `totalStock = availableStock + reservedStock`; "in stock" for the storefront means `availableStock > 0`; overselling prevented by a conditional update on `availableStock`.                                                                                                                                                                                                                         |
| Guest vs. blocked users                 | `UserStatus.BLOCKED` accounts are refused at login with a distinct message but the **same 401 shape**; unknown email and wrong password return byte-identical bodies so the API cannot be used to enumerate registered addresses.                                                                                                                                                                   |
| Account claim                           | `POST /auth/claim-account` attaches a guest cart (and its coupon) to a newly registered/known account, validated by matching the cart token hash.                                                                                                                                                                                                                                                   |
| Wishlist                                | Separate concern from cart (`/me/wishlist`), stored as a join table; no pricing on wishlist rows, so a price change is always read live.                                                                                                                                                                                                                                                            |
| Settings                                | Keyed rows with JSON `value` + `SETTING_DEFAULTS` in code, so the app boots with an empty table and unknown keys never break a request.                                                                                                                                                                                                                                                             |
| Dashboard                               | Read-only aggregations (`groupBy`/`aggregate`), TTL-cached (`cache.dashboardTtlMs`), admin-only; no denormalized counters table, because at this scale a cached aggregate is cheaper to keep correct than a materialized one.                                                                                                                                                                       |
| Customers admin view                    | List + detail over orders/user, with no sensitive columns serialized and no ability to read another user's private data.                                                                                                                                                                                                                                                                            |
| Audit                                   | `AuditLog` written by services on state changes (status transitions, admin mutations), with actor, action, entity, before/after and requestId.                                                                                                                                                                                                                                                      |
| i18n                                    | `?lang=`/`@Lang()` supports `ar`/`en` for **validation and error messages only**; product content is stored as authored (no translation table specified).                                                                                                                                                                                                                                           |

---

## 5. Infrastructure decisions

### Redis is optional

`REDIS_URL` defaults to empty. `SettingsService` and the dashboard cache use an in-process
`Map` with TTL. Correctness does not depend on Redis, so a single-instance deployment works and
the only cross-instance concern (cache coherence) is bounded by the TTL.
**Rejected:** requiring Redis (unavailable in this environment, and it would block the whole app
for a nice-to-have).

### Notifications are driver-pluggable, and the only driver is `log`

`NotificationDriver` interface + `LogNotificationDriver`. No SMTP/SMS credentials were supplied,
so a real driver is a new class plus config — not a change to callers. Business code emits typed
events (`notifications/events.ts`) rather than deciding delivery.
**Consequence:** "customer receives an email" is _not_ verifiable here; the event is provably
emitted and logged, and that distinction is stated rather than glossed over.

### Uploads: local driver is the default

`UPLOAD_DRIVER=local` writes under `UPLOAD_DIR`, served statically at `/uploads/` by
`configureApp`. Validation is by **magic bytes** (not extension or `mimetype`, both client-controlled)
plus `MAX_UPLOAD_SIZE_MB`; filenames are generated, so a user cannot choose a path or a stored name.
The S3 driver exists behind the interface but is untested — no bucket/credentials were provided.

### Scheduling uses `@Interval`, not cron expressions

`expire-unpaid-orders`, `activate-scheduled-products` and `purge-expired-tokens` run on
`@Interval` with periods ≥ 60 s. Cron strings imply a timezone, and Supabase/app-server timezones
differ; a periodic idempotent sweep is also self-healing after downtime, which a daily cron is not.
Each job is written to be safe to run twice.

### Bootstrap is split from the pipeline

`src/app.setup.ts` exports `configureApp()` (prefix, static assets, helmet, CORS, global pipe,
filter, interceptors, shutdown hooks, Swagger, `trust proxy`); `main.ts` is only
create → `configureApp` → `listen`. e2e tests boot **the same function**, so a test that passes
proves something about the real pipeline. A test-only copy of the pipe configuration would prove
nothing.

### Swagger outside production only

`enable/shutdown hooks` and `/api/docs` are registered when `IS_PROD !== 'true'`, keeping the
route surface smaller in production while remaining available in development.

### Health check

`GET /api/v1/health` (public) uses `@nestjs/terminus` with a DB indicator, so an orchestrator can
distinguish "process up" from "can serve traffic".

---

## 6. TypeScript / tooling decisions

### `module`/`moduleResolution: nodenext`, but no `"type": "module"` in `package.json`

The installed NestJS 12 packages (`@nestjs/common`, `@nestjs/core`, `@nestjs/testing`) are ESM-only
at the root, while the app itself compiles to CommonJS for `nest build`/`node dist/main.js`.
Under `nodenext`, importing an ESM-only _or_ extension-ambiguous module from CJS requires the
explicit extension, hence the `.js` suffix on relative imports throughout `src/` — that is a
requirement of the resolution mode, not a style preference.

### Jest runs in ESM mode

`jest.config.ts` sets `extensionsToTreatAsEsm`, `transform` → `ts-jest` with `useESM` and a
per-transform `tsconfig` override (`module: ESNext`, `moduleResolution: Bundler`,
`verbatimModuleSyntax: false`), plus `moduleNameMapper` to strip the `.js` suffix, and the
`--experimental-vm-modules` flag in the npm script. `test/setup/globals.ts` bridges the `jest`
object, which is not a global under ESM.

### Strictness was never relaxed to pass the build

`strict: true` is unchanged; the only deviation is `strictPropertyInitialization: false`, because
DTO properties are declared for `class-validator`/Swagger decorators and are populated by
`plainToInstance` — with it enabled every DTO would need `!` or a constructor.
`tsconfig.json` has **no `include`**, deliberately: `tsc -p tsconfig.json --noEmit` then typechecks
`src/`, `test/` (including the e2e specs and factories) and `prisma/seed/`, so test code cannot rot
silently. `tsconfig.build.json` narrows to `src` and excludes specs for the shipped bundle.
No `any` escapes, disabled lint rules, or `skipLibCheck` workarounds were introduced.

### Lint is `oxlint --type-aware` over `src/`, `test/`, `prisma/`

Three `no-base-to-string`/`no-misused-spread` warnings pre-date this work
(`token.service.ts:199`, `coupons.service.ts:122`, `coupons.service.ts:184`) and were left as
warnings — 0 errors. New warnings introduced by my own files were fixed instead of suppressed; no
rule was turned off to get a green run.

### Seeds are idempotent and safe to re-run

Every seed uses `upsert` on a natural key and no seed deletes or truncates anything, so
`npm run seed` is repeatable and never destroys data. Seeds were **not executed against the
supplied database** (see §7).

---

## 7. What was deliberately not done

1. **No destructive database operation against the supplied Supabase database.**
   `prisma migrate`/`db push`, `prisma seed` and the e2e `TRUNCATE` were not run against it. The
   e2e harness fails closed rather than falling back to `DATABASE_URL`.
2. **No fabricated credentials or endpoints.** Paymob, SMTP and S3 are configured through
   placeholders; code paths degrade to logs/no-ops instead of pretending success.
3. **No tests disabled, skipped, or weakened** to reach a green run.
4. **Frontend work** is out of scope — backend only.
5. **No guard added to `StockReservationService.returnToStock`.** Unlike `release`/`dispatch`, the
   return writes no `AND "soldCount" >= n` condition, so a hypothetical second `RETURN` for the same
   units would inflate `availableStock`/`totalStock` and drive `soldCount` negative (the schema checks
   the first two invariants, not `soldCount` — confirmed against `pg_constraint` on the live database).
   It is not reachable: `REFUNDED` is terminal, so exactly one transition can ever ask for a return of
   a given line, and 64 orders / 111 ledger rows contain no negative counter. Writing an untestable
   guard for a path the state machine forbids would add a branch nobody can prove works, so the
   asymmetry is documented instead. If a restock-from-return feature is ever added, the guard belongs
   there with a test.

## 8. Open blockers (environment, not code)

| Blocker                                                      | Evidence                                                                                                                                                                                       | Impact                                                                                                    |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| No test Postgres                                             | `TEST_DATABASE_URL` unset; local port 5432 refused connections; `.env` targets the live pooler                                                                                                 | e2e specs are written and typechecked but cannot be executed                                              |
| Jest 30 on Node 22 cannot `require()` ESM-only Nest packages | `npm run test:e2e` → `Must use import to load ES Module @nestjs/common/index.js`, raised from CJS `@nestjs/throttler`; Jest's own message asks for Node ≥ 24.9, and only v22.23.3 is installed | `test:e2e` fails at module load; unit suites are unaffected (they never import the throttler's CJS entry) |

**Resolved since this section was first written: the unit runner.** `npm test` used to abort with
`test/setup/globals.ts`, the `ts-jest` transformer and the preset reported as "not found" although all
of them exist on disk. The cause is not the project: Jest 30 resolves every module through
`unrs-resolver`, whose native binding imports `VCRUNTIME140.dll` / `VCRUNTIME140_1.dll`, and this
machine has neither (the VC++ 2015-2022 x64 redistributable is not installed; `System32` has no copy).
`require()` of the binding answers `ERR_DLOPEN_FAILED`, jest-resolve swallows that as "not found", and
every path — including `ts-jest` — fails the same way. The project's other native modules load because
they link the CRT statically. With the runtime reachable on `PATH`, **17 suites / 169 cases execute and
pass**; the durable fix is to install the redistributable rather than to point `PATH` at whichever
application happens to ship a copy. No file was vendored, `jest.config.ts` was not touched, and the
symptom is documented here because "the tests do not run" reads as a verdict on the code.

**Resolved since this section was first written:** the `P1000` authentication failure. The
credentials in `.env` now authenticate against the session-mode pooler, `prisma migrate status`
answers "Database schema is up to date!" (1 migration), and the app boots with
`Database connection established`. Migrations and seeds were still never _pushed_ to that database
(item 1 of §7), and the e2e `TRUNCATE` harness is still refused — the live database is used as the
verification target precisely because its data must survive.

Fixing the remaining items is an environment/credentials task, not a code change; each is reported
as unverified instead of being worked around.

### Password rotation is required regardless of connectivity

The database password was pasted into a chat transcript and was also present in `.env.example` — a
file intended to be committed as a template. `.env.example` now holds placeholders only, but the
secret itself must be treated as disclosed and rotated. Prisma's
`PrismaClientConstructorValidationError` also echoes full connection strings into terminal output
when an invalid override is passed, which is a second reason to keep real credentials out of
throwaway debug scripts.

---

## 9. Paymob Unified Checkout (Phase 1)

Phase 1 is `POST /payments/paymob/create`, `POST /payments/paymob/webhook`,
`GET /payments/paymob/status/:orderId`, the signature gate, idempotency, boot-time configuration
validation and the billing rules. Expired-`PENDING` cleanup, retry policy and the full
manual-refund flag are deliberately deferred to Phase 2, after a live payment has been observed.

### Intention API (Unified Checkout), not the legacy auth → order → payment-key chain

The legacy three-call sequence is replaced by one `POST /v1/intention/`, which carries amount,
currency, billing data, the merchant references and both callback URLs in a single authorised
request, and by Paymob's hosted `unifiedcheckout/?publicKey=…&clientSecret=…` page. The old
endpoints (`/payments/paymob/return`, `POST /payments/orders/:id/start`, the webhook under
`/payments/webhooks/paymob`) are removed rather than kept as aliases: two live routes that both
claim to confirm money is a reconciliation hazard, and nothing external depends on them yet.

**Rejected:** wrapping the legacy flow behind the same interface (it would keep a second,
worse-documented path alive for the same money).

### The gateway call never runs inside a database transaction

`startAttempt` is three steps: **Tx1** opens a transaction, takes `SELECT "id" FROM "Order" WHERE
id = $1 FOR UPDATE`, closes any `PENDING` attempt as `SUPERSEDED` and inserts the new `PENDING`
row, then commits. **Outside any transaction** the provider is called. **Tx2** stamps the
intention ids, or marks the attempt `FAILED / PROVIDER_START_FAILED` if the gateway threw.

Prisma's interactive transactions default to a 5 s timeout and the pooler allows 5 connections, so
a provider call inside a transaction turns a slow Paymob reply into `P2028` and parks a pooled
connection for the duration. A failed gateway call must not roll back the attempt row either — the
row is the record that an attempt existed.

### A row lock instead of a partial unique index

`Payment` would ideally be constrained as "at most one `PENDING` row per order". Prisma's schema
language cannot express a partial unique index, and its `migrate diff` would fight a hand-written
one on every future schema change. The lock says the same thing: the second concurrent `create`
cannot read the order until the first has committed, so it supersedes the row the first created
instead of racing it.

### One `Payment` row per attempt, and a late success revives the row it belongs to

Each `create` mints a new attempt row whose own `id` is sent as Paymob's `special_reference`. A
success callback for a **superseded or failed** attempt still confirms the order when the order is
unpaid and still `AWAITING_PAYMENT`, and the attempt row is rewritten to `PAID` with
`failureReason` cleared: the customer did pay on that checkout link. Clearing the reason is the one
place a payment history would otherwise be lost, so a revival of an already-closed row also writes
its own audit entry (`PAYMENT_ATTEMPT_REVIVED`, `entityId` = the attempt id) carrying the `status`
and `failureReason` it was found in, plus a warn log. If the order is already paid,
the second transaction becomes its own `PAID` row plus a `DOUBLE_PAYMENT_REVIEW` audit entry and an
error log — the flag that an admin can act on is Phase 2.

### Callback rules that were argued out rather than guessed

- **`pending = true` is non-final.** Nothing is written at all — including the transaction id.
  Storing it would make the later final success for the same transaction look like a duplicate and
  the order would never be confirmed. The delivery answers `200 { handled: false, reason: 'PENDING' }`.
- **A void or refund never rewrites a confirmed payment.** `PAID` stays `PAID`; the reversal is
  recorded as a `PAYMENT_REVERSAL_NOTICE` audit row for a human to refund.
- **A declined attempt fails only the attempt row**, so the order stays payable inside its window.
- **Amount/currency mismatch is neither `PAID` nor `FAILED`** (see the §2 entry above).
- **Acknowledgement is always `200`** (`@HttpCode(HttpStatus.OK)`): a `500` makes the gateway retry
  a delivery that was already processed, and a `201` (Nest's POST default) is read as a failure.

### `payment_methods` is a flat array of integers

`{"payment_methods": [{"integration_id": 4405}]}` is the legacy payment-key shape. The intention
endpoint expects `"payment_methods": [4405]` and answers *Integration ID/Name does not exist*
for the other form. Verified against Paymob's own collection, where the field is documented as
"Enter your integration ID as an Integer".

### `currency` may arrive as a numeric id

Some deliveries report `currency` as Paymob's internal id (`832`) instead of the code. Comparing
that string to `EGP` would reject real money, so `PAYMOB_CURRENCY_IDS` maps the ids that are known
(`832 → EGP`) and anything unmapped falls back to an upper-cased comparison. **Honest limitation:**
only the EGP id was confirmed; a new currency needs its id added.

### `intention_order_id` is a number, not a string

Paymob's sample response returns `"intention_order_id": 399862108`. The field is typed
`string | number` and coerced with the same helper used for every other id, so the stored
`paymobOrderId` still matches `obj.order.id` on the callback. Without the coercion the third
routing fallback would never resolve.

### Billing: `country` is sent as `EGY`, against the approved `EG`

The instruction was `"EG" unless the docs show Paymob requires another code`. Paymob's own worked
example sends `"country": "EGY"` — the three-letter form — so `EGY` is what the code sends. This is
a deliberate, documented deviation, and the one field most likely to need a live-test correction.

Other billing rules, all as approved and covered by specs: a single-word `receiverName` becomes
`first_name` with `last_name = "NA"`; names are truncated to the documented 50 characters;
`apartment`/`floor` are sent as empty strings because the docs list them as optional (switch to
`"NA"` if the gateway rejects them); `governorate` maps to `state`. **Not verified:** whether
Paymob accepts `""` for optional fields — no request has been sent yet.

### Phone numbers are validated, never passed through

Numbers already in `+20…` form are checked and rejected when invalid (`+2012345`, `+209999999999`),
alongside local formats; landlines are refused because the intention API's billing phone is a
mobile wallet/card-issuer contact. There is no "leave it as-is" branch: a rejected checkout is
better than a payment key that silently cannot reach the customer.

### The webhook takes no DTO

The delivery carries dozens of fields this integration does not model. Bound to a DTO, the global
`ValidationPipe({ whitelist: true, forbidNonWhitelisted: true })` would answer `400` before the
signature was ever checked — Paymob would see a failing merchant for a body it did not forge.
The route reads `req.body` defensively; the DTO exists only as `@ApiBody` documentation. Trust comes
from the HMAC and nothing else.

### `providerRef` is the intention id; `paymobTransactionId` is the transaction id

Both are nullable and both are documented on the model. `providerRef` must be nullable because the
`PENDING` attempt row is inserted **before** Paymob answers; `paymobTransactionId` carries the
unique idempotency key and is filled only by a callback. The old 5-tuple HMAC had nothing to write
into these columns, so conflating them would have been invisible until the first real payment.

### The migration SQL was produced by `migrate diff`, not `migrate dev --create-only`

`prisma migrate dev` refuses to run in this environment (*"Prisma Migrate has detected that the
environment is non-interactive"*), so the same SQL was generated read-only: a copy of the schema
reverted to the state of the committed `init` migration was diffed with
`prisma migrate diff --from-schema-datamodel … --to-schema-datamodel … --script`, which contacts no
database and needs no shadow database. The result was written into
`prisma/migrations/20261101142930_paymob_unified_checkout/migration.sql` **unapplied**, and is
purely additive: two nullable columns, one unique index, one index. Prisma's warning about creating
a unique constraint is inert here — every existing row gets `NULL`, and Postgres treats `NULL`s as
distinct. `migrate deploy` waited for explicit approval, which was given: `migrate status` first
reported no drift and this migration as the only pending one, `migrate deploy` applied it, and a
read-only `information_schema`/`pg_indexes` query confirmed both columns (nullable) and both indexes
on the live database without touching a row.

### The callback's signature is stripped from every log line

`hmac` arrives as a query parameter, and Express' `request.url` — which both the access log and the
error filter interpolate — includes the query string. `logging.interceptor.ts` and
`all-exceptions.filter.ts` now log the path up to the `?`. Both files already promised that a query
string is never logged; the code simply did not do it. A signature in a log file is a secret in a
log file, and a signature paired with the payload the same delivery carries is a replayable
confirmation. Covered by `logging.interceptor.spec.ts` and one case in `all-exceptions.filter.spec.ts`.
