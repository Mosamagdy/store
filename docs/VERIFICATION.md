# Verification report — end to end

This is the closing report for the verification engagement (phases 0–12). It records what was
actually executed against the **running API and the live Supabase database**, which defects were
found, how each was fixed, and how each fix was re-proven. Nothing here is claimed as verified that
was not exercised; anything that could not be executed here is listed as **unverified** with the
reason.

Read alongside [`README.md`](../README.md) (verification status per command) and
[`DECISIONS.md`](DECISIONS.md) (the reasoning behind each fix). Money is integer piastres
(`…Cents`) everywhere; stock is written only through `StockReservationService`/`InventoryService`;
order status only through `OrderStatusService`; pricing only through `PricingService`.

## Ground rules that held throughout

- Every write-heavy probe was run **once**; read-only probes were re-run freely.
- **No destructive database operation**, no real payment, no new dependency, no unapproved
  migration, no test disabled or weakened, no lint rule or TS strictness relaxed to reach green.
- All rows created by verification (products A–N, 64+ `EX-…` orders, 111 ledger rows, the E2E
  customer accounts) are **deliberately preserved** as test data.
- Verification gate for any change: `prettier --check` → `tsc --noEmit` → `oxlint --type-aware` →
  `nest build` → **jest executed** → live API/DB probe.

## Static gate (final state)

| Command                                  | Result                                                 |
| ---------------------------------------- | ------------------------------------------------------ |
| `tsc -p tsconfig.json --noEmit`          | historical exit 0 for that engagement. Current `qa-fixes` tree exits 2 — see README (QA-0047). |
| `oxlint --type-aware src/ test/ prisma/` | exit 0 — 0 errors, 3 pre-existing warnings (untouched) |
| `nest build`                             | exit 0                                                 |
| prettier `--check` (all touched files)   | "All matched files use Prettier code style"            |
| `jest` (24 suites / 270 cases executed)  | exit 0 — 24 passed, 270 passed, 0 failed               |

The three lint warnings pre-date this work (`token.service.ts`, `coupons.service.ts` ×2) and were
left as warnings rather than suppressed; every warning introduced by an edited file was fixed.

## Defect register

Eight defects were found against the live system. Each was reproduced (or its absence proven),
fixed, and re-verified. The probe tally is the **final green re-run** for that fix.

| #   | Defect (symptom, not guess)                                                                                        | Fix location                                                                                                                                                 | Re-verified by       | DECISIONS entry                                          |
| --- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------- | -------------------------------------------------------- |
| 1   | Order numbers were allocated without an atomic sequence under concurrent checkout                                  | `order-factory.service.ts`, `checkout.service.ts`, `prisma.service.ts`                                                                                       | P4b 16/0             | §2 (state machine / order factory)                       |
| 2   | Address corrections rewrote the denormalised `governorate` bypassing the active-zone gate checkout already used    | `orders.service.ts` (`assertUsable` in `patchAddress`), `shipping.service.ts`                                                                                | P8E 27/0             | "Shipping zones gate address corrections"                |
| 3   | `?state=` filtered the returned page in memory, so `meta.total` described the unfiltered table and a page hid rows | `stock-state.query.ts` (SQL CASE → id set folded into `where.id = { in: [...] }`), `inventory.service.ts`                                                    | P9C 24/0             | "A derived stock state is filtered in SQL"               |
| 4   | `/admin/products?stockState=low` used a hardcoded `lte: 5` instead of each product's own threshold                 | `stock-state.query.ts` (`productIdsBelowOwnThreshold`), `admin-products.service.ts`                                                                          | P9C 24/0             | "\"Low stock\" is each product's own threshold"          |
| 5   | Dashboard low-stock used a constant `LOW_STOCK_SCAN_CEILING = 50` and filtered after `take`, hiding a 60/80 item   | `dashboard.service.ts` (`productIdsAtOrBelowOwnThreshold` → SQL id set, emptiest-first, cap 20), `dashboard.service.spec.ts`                                 | P10C 19/0, P10A 21/0 | "The dashboard asks the database which products are low" |
| 6   | `?days=14` answered 200 while the DTO type, Swagger enum and cache key said `7 \| 30 \| 90`                        | `dto/dashboard-query.dto.ts` (`@IsIn(PERIOD_DAYS)`)                                                                                                          | P10A 21/0, P10C 19/0 | "The dashboard period is a published bucket"             |
| 7   | Config factories read raw `process.env` and crashed on variables the schema marks optional-with-default            | `env.validation.ts` (exported `envDefaults`), `configuration.ts` (`toStr`/`toCsv`/`toNum` empty-guard), `configuration.spec.ts`, `inventory.service.spec.ts` | P10D 7/0, unit suite | "Config factories must supply the schema's own defaults" |
| 8   | A framework 4xx outside the named set (415/422) was reported as `code: INTERNAL` with its message masked           | `all-exceptions.filter.ts` (unmapped 4xx → `BAD_REQUEST`, message exposed; still bounded below 500), new `all-exceptions.filter.spec.ts`                     | P11B 5/0, unit suite | "A framework 4xx is never labelled INTERNAL"             |

Defect #7's severity is stated honestly: it was **not** a production boot crash. `ConfigModule`'s
`assignVariablesToProcess` seeds the validated defaults into `process.env` before the factories run,
so a normal `npm run start` never tripped it — proven by driving the real
`ConfigModule.forRoot({ envFilePath: [], validate, load })` with a stripped environment. It is a
latent crash for any factory caller outside that sequence (the repository's own specs, and any future
CLI/job). It was fixed because a config layer that only works when one specific library has primed
`process.env` first is the defect, regardless of whether the happy path hides it.

## Phase-by-phase results

Each phase was driven through the live HTTP API and cross-checked against raw SQL. The figures are
from the executed probes' own tallies (redacted journals on disk), not estimates.

- **Phase 0 — order-number allocation & concurrent checkout.** Atomic allocation verified; a
  measured parallel burst produced unique, contiguous numbers, with overload answered by
  `503 SERVICE_BUSY` (a whole-transaction rollback — no partial reservation), never a corrupt
  number. 3-way concurrency at the real shelf limit: 5 winners / 1 refusal / shelf 0, never negative.
- **Phase 7 — payment sandbox & payment security.** Webhook is HMAC-verified over **raw bytes**
  (timing-safe), amount/currency compared to the stored order, idempotent retries return
  `handled: DUPLICATE`, a COD order's confirmation is refused and audited, and the return route
  carries zero payment authority. Final green runs: P7b 7/0, P7c2 11/0, P7d2 22/0, PAY3 22/0, PAYP 13/0.
- **Phase 8 — order lifecycle.** Legal transitions enforced, illegal ones rejected; cancellation
  releases stock + coupon, dispatch consumes reservation, refund returns stock; expired-unpaid sweep
  verified. The address-gate fix (#2) re-verified by P8E 27/0.
- **Phase 9 — inventory consistency.** Ledger reconciles `SUM(quantityDelta) = availableStock`;
  derived state filtered in SQL (#3) and own-threshold alerting (#4); regression spec for
  filter-before-pagination added. Final green run P9C 24/0.
- **Phase 10 — admin dashboard.** Every KPI recomputed in SQL with the service's own rules and
  matched against the live data; low-stock decided in SQL including empty shelves (#5), period bucket
  validation (#6), config-layer correctness (#7) proven live. Final green runs: P10A 21/0, P10C 19/0,
  P10D 7/0. Unit suite brought to genuinely executing state (see the MSVC-runtime prerequisite in
  README).
- **Phase 11 — security & edge cases.** Authentication (garbage / `alg:none` / wrong-secret-forged /
  tampered-signature tokens all → 401), authorization (customer → 403 on the admin surface),
  cross-customer IDOR (→ 403, tracking not enumerable), validation breadth (`forbidNonWhitelisted`,
  `ParseUUIDPipe`, non-numeric page value, over-long password), SQL-injection-shaped search treated as
  a literal, no `passwordHash`/`password` ever serialized, error envelope with no stack trace, helmet
  headers present (no `x-powered-by`, `nosniff` set), JSON 404 on unknown routes, per-route rate limit
  observed (`429 / THROTTLING`), upload content-first rejection (415/422). Fix #8 emerged from this
  phase and was re-verified live. Final green runs: **P11A 23/0, P11B 5/0**.
- **Phase 12 — reports & Postman collection.** This report; the collection
  [`postman/Exir_Labs_API.postman_collection.json`](../../postman/Exir_Labs_API.postman_collection.json)
  (121 requests, 107 unique `method + path` endpoints) was validated against the live route map printed
  at boot and matches controller-for-controller; the environment file `Exir_Labs_Local.postman_environment.json`
  carries the `{{baseUrl}}`/variable set.

## Security posture confirmed in Phase 11 (not a fix — a pass)

These were already correct and are recorded so a reader knows they were checked, not assumed:

- **Default-deny auth**: global `JwtAuthGuard`; `@Public()` is the only bypass; `RolesGuard` fails
  closed on `@Public() + @Roles()` misconfiguration.
- **No user enumeration**: login uses one generic message for unknown-email and bad-password; public
  tracking with a valid number but wrong email returns the same 404 as an unknown order.
- **Server-side money**: an unexpected `totalCents`/`role` in a body is a 400, not a dropped field;
  `PATCH /me` cannot change `role`.
- **CORS**: only allow-listed origins are echoed with credentials; a foreign origin gets no
  `Access-Control-Allow-Origin`. Observation (harmless, not a defect): `Access-Control-Allow-Credentials:
true` is emitted even on a rejected preflight because it is configured globally; without the matching
  `Allow-Origin` the browser discards it. Left unchanged.

## Not verified here (environment, not code)

- **`npm run test:e2e`**: needs a throwaway database whose name contains `test` (`TEST_DATABASE_URL`),
  which was not supplied; the harness refuses to infer `DATABASE_URL` and refuses to truncate a
  non-test database. Separately, Jest 30 on Node 22 cannot `require()` the ESM-only `@nestjs/common`
  through the CJS `@nestjs/throttler` entry; Node ≥ 24.9 resolves it. The specs are written and
  typechecked.
- **The Jest runner prerequisite**: `unrs-resolver`'s native binding needs the MSVC 2015-2022 x64
  runtime (`VCRUNTIME140.dll` / `VCRUNTIME140_1.dll`) on `PATH`. Without it the runner reports every
  module "not found" and never starts. The suite was executed here by making the runtime reachable;
  nothing was vendored and `jest.config.ts` was not changed. The durable fix is to install the
  redistributable.
- **Real Paymob credentials / SMTP / S3**: not supplied. Payment provider exercised in `mock` mode.
  The Intention API request shape, the signed field list and order, the `?hmac=` delivery and the
  response fields were transcribed from Paymob's own documentation and Postman collection — but no
  request has ever been sent to the gateway, so the protocol is *documented*, not *exercised* (see
  [`PAYMOB.md`](PAYMOB.md)). The `billing_data` optional-field and `country` spellings are exactly
  the kind of detail only a live intention can settle.
- **Proxy-header rate-limit keying**: `ThrottlerBehindProxyGuard` is defined but **not registered**;
  the built-in `ThrottlerGuard` + `server.set('trust proxy', 1)` is what runs. Behind a real front-end
  proxy this resolves the client correctly; that path cannot be exercised on a direct localhost target,
  so it is reported as unverified rather than assumed.

## Exact modified-file list (this engagement's code + docs delta)

Source files changed, by defect. Scratch probe/runner files (`.tmp-*`) are session-only tooling and
are **not** part of the delivered code.

**Defect #1** (order-number allocation, phase 0)

- `src/modules/orders/order-factory.service.ts`
- `src/modules/checkout/checkout.service.ts`
- `src/prisma/prisma.service.ts`

**Defect #2** (address-correction zone gate, phase 8)

- `src/modules/orders/orders.service.ts`
- `src/modules/shipping/shipping.service.ts`
- `src/modules/orders/order-status.service.ts`, `src/modules/orders/orders.module.ts`
- `src/modules/orders/orders.service.spec.ts`, `src/modules/orders/order-status.service.spec.ts`

**Defects #3 / #4** (SQL-decided stock state, own threshold, phase 9)

- `src/modules/inventory/stock-state.query.ts`
- `src/modules/inventory/inventory.service.ts`
- `src/modules/products/admin-products.service.ts`

**Defect #5** (dashboard low-stock decided in SQL, phase 10)

- `src/modules/dashboard/dashboard.service.ts`
- `src/modules/dashboard/dashboard.service.spec.ts`

**Defect #6** (period bucket, phase 10)

- `src/modules/dashboard/dto/dashboard-query.dto.ts`

**Defect #7** (config factories supply schema defaults, phase 10)

- `src/config/env.validation.ts`
- `src/config/configuration.ts`
- `src/config/configuration.spec.ts`
- `src/modules/inventory/inventory.service.spec.ts` (corrected expectation)

**Defect #8** (framework 4xx never labelled INTERNAL, phase 11)

- `src/common/filters/all-exceptions.filter.ts`
- `src/common/filters/all-exceptions.filter.spec.ts` (new)

**Payment-surface files touched during phase 7 verification**

- `src/modules/payments/payments.service.ts`, `src/modules/payments/payments.controller.ts`
- `src/modules/payments/payments.service.spec.ts`
- `src/common/interceptors/response-envelope.interceptor.ts` (+ `.spec.ts`)
- `src/common/exceptions/error-codes.ts`

**Documentation**

- `README.md`
- `docs/DECISIONS.md`
- `docs/PAYMOB.md`
- `docs/SEEDS.md`
- `docs/VERIFICATION.md` (this report)

No file outside the above was modified for a fix. No schema migration was pushed and no seed was
applied to the live database (§7 of `DECISIONS.md`).

---

## Paymob Unified Checkout — Phase 1 (later work, recorded separately)

The table above reflects the state after Phase 1 of the payment rewrite, which replaced the legacy
auth → order → payment-key flow with the Intention API.

| Command                                  | Result                                                              |
| ---------------------------------------- | ------------------------------------------------------------------- |
| `tsc -p tsconfig.json --noEmit`          | recorded exit 0 for that phase. Current `qa-fixes` tree exits 2 — see README (QA-0047). |
| `oxlint --type-aware src/ test/ prisma/` | exit 0 — 0 errors, the same 3 pre-existing warnings in untouched files |
| `nest build`                             | exit 0                                                              |
| `jest` (unit suites)                     | exit 0 — 24 suites / 270 cases passed, 0 failed                      |
| `prisma migrate diff … --script`         | exit 0 — additive SQL only; **no database was contacted**            |
| `prisma migrate dev --create-only`       | **did not run**: "Prisma Migrate has detected that the environment is non-interactive" |
| `prisma migrate status` (after approval) | exit 1 with **no drift**: 2 migrations, the paymob one the only pending |
| `prisma migrate deploy`                  | exit 0 — `20261101142930_paymob_unified_checkout` applied after explicit approval |
| `prisma generate`                        | **blocked by `EPERM` on the query-engine DLL** (a running `npm run start:dev` holds it); the generated client was already current, so `tsc` and the build are unaffected |
| read-only schema probe (`information_schema`, `pg_indexes`) | both new columns present and nullable, both indexes present; 25 `Payment` rows untouched, 0 rows written |
| boot against the real database with `PAYMENT_PROVIDER=paymob` | started clean; all three `payments/paymob/*` routes mapped; `GET /health` 200; unauthenticated `create`/`status` 401 `UNAUTHORIZED`; signature-less `webhook` 401 `PAYMENT_SIGNATURE_INVALID` (proves `@Public()` and that no whitelist pipe touches the body) |
| access log observed on that boot         | `[HTTP] POST /api/v1/payments/paymob/webhook 401 …` — path only, no query string (the signature can never be archived in a log line) |

**Executed vs written.** New or rewritten unit specs that ran green: `payments.service.spec.ts`,
`paymob-hmac.service.spec.ts`, `paymob.provider.spec.ts`, `paymob.client.spec.ts`,
`paymob-billing.spec.ts`, `src/config/payment-env.spec.ts`, `src/common/utils/url.util.spec.ts`.
`test/payments.e2e-spec.ts` is **written and typechecked but never executed** — it truncates every
table and `TEST_DATABASE_URL` is not set here, and it would also need the Node ≥ 24.9 / ESM
throttler prerequisite above.

**Two bugs the re-reading caught that the code alone would not have shown:** `payment_methods` was
being sent in the legacy `[{integration_id: n}]` shape (the intention endpoint answers *Integration
ID/Name does not exist*), and the hosted checkout URL lost its documented trailing slash through the
`joinUrl` helper. The second was found by a test that was right and code that was wrong.
