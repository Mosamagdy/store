# Elixir Labs — Backend (إكسير)

NestJS 12 REST API for the Elixir / إكسير store: catalog, pricing, cart, checkout, orders,
Paymob payments, admin back office, and scheduled jobs, on Supabase Postgres through Prisma.

- **Runtime:** Node.js ≥ 22.12 (`nodenext` module resolution), TypeScript 6, NestJS 12, Prisma 6
- **API prefix:** `/api/v1` · **Swagger (non-production):** `/api/docs`
- **Money:** always integer piastres in `…Cents` fields — never floats, never client-supplied
- **Design record:** [`docs/DECISIONS.md`](docs/DECISIONS.md) — every assumption and rejected alternative

---

## Quick start

```bash
cd backend
npm install
npx prisma generate            # generates the Prisma Client into node_modules/.prisma
cp .env.example .env           # then fill in real values — never commit .env
npm run db:check               # verifies connectivity + migration state (read-only)
npx prisma db push             # or: npx prisma migrate dev  (needs a valid DIRECT_URL)
npm run seed                   # idempotent: settings, shipping zones, categories, products, admin
npm run start:dev              # http://localhost:3000/api/v1
```

`.env` is validated at boot by zod (`src/config/env.validation.ts`); the process refuses to start
with a missing or malformed variable instead of failing on the first request.

### Verification status on this machine

Read this before trusting any green checkmark — it is the honest state of the repository:

| Command                                                   | Result                                                                                |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `npx tsc -p tsconfig.json --noEmit`                       | ❌ exit 2 on `qa-fixes` (QA-0047, re-run 2026-11-26). `ProductUpdatedPayload` is not a `Record<string, unknown>` in `activate-scheduled-products.job.ts` and `admin-products.service.ts`; `reconcile-pending-payments.job.ts` returns a summary where `Promise<void>` is required; `inventory.service.spec.ts` mocks omit `findFirstOrThrow`. |
| `npm run lint` (`oxlint --type-aware src/ test/ prisma/`) | ✅ exit 0 — warnings only. Unused `Role` / `ADMIN_ONLY_ROLES` imports removed (QA-0019). Remaining warnings are outside that fix. |
| `npm run build` (`nest build`)                            | ✅ exit 0                                                                             |
| `npx prisma validate`                                     | ✅ exit 0 — "The schema is valid"                                                     |
| `npx prisma generate`                                     | ✅ exit 0 — client generated (v6.1.0)                                                 |
| `npm run db:check` (`prisma migrate status`)              | ✅ "Database schema is up to date!" — 1 migration, live pooler reachable              |
| app boot                                                  | ✅ every module initialises, every route maps, DB connection established              |
| live API + database probes                                | ✅ phases 0–11 driven against the running app; eight defects found and re-verified    |
| unit tests                                                | ✅ **18 suites / 177 cases executed, 0 failed** — needs the runner prerequisite below |
| `npm run test:e2e`                                        | ⛔ **not executed** — needs a throwaway test database (see below)                     |

**Two environment prerequisites, not code defects:**

1. **The Jest runner needs the Microsoft Visual C++ 2015-2022 x64 runtime on `PATH`.** Without it
   `npm test` aborts during configuration with "Module `test/setup/globals.ts` in the setupFiles
   option was not found" — and, once that entry is emptied, the same for `ts-jest`. Nothing is
   missing from disk: Jest 30 resolves every module through `unrs-resolver`, whose native binding
   imports `VCRUNTIME140.dll` / `VCRUNTIME140_1.dll`. Loading it fails with `ERR_DLOPEN_FAILED`
   while the project's other native modules (Prisma's query engine, oxlint, parcel-watcher,
   argon2 — all statically linked) load fine, and `System32` has no copy of either DLL on this
   machine. The durable fix is to install the redistributable; the suite was run here by prefixing
   the child process's `PATH` with a directory that already holds the x64 copies. No file was
   installed, copied or vendored into the repository, and `jest.config.ts` was not changed.
2. **`npm run test:e2e` requires `TEST_DATABASE_URL`.** The suite truncates every table, so the
   harness refuses to infer a target from `DATABASE_URL` and refuses any database whose name does
   not contain `test`. Additionally, Jest 30 on Node 22 cannot `require()` the ESM-only
   `@nestjs/common` through the CJS `@nestjs/throttler` entry point, so the e2e specs currently
   fail at module load; Node ≥ 24.9 resolves it. The specs are written and typechecked.

The earlier `P1000` authentication failure against the Supabase pooler is resolved: the app,
`prisma migrate status` and the verification probes all reach the live database now. The behaviour
of the implemented phases is therefore verified **against the running API and the live database**,
and the unit suite now runs here too (see prerequisite 1 for what that takes). The seed scripts
have _not_ been applied to that database — the `Setting`
table is empty, so every setting resolves to its coded default — and no destructive operation was
ever run against it; the rows created by verification are deliberately preserved as test data.

---

## Supabase connection setup

Three different hosts are often confused; only two are usable from an IPv4 network:

| What Supabase offers    | Host / port                               | Works with Prisma here?                                                                                                                            |
| ----------------------- | ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Direct connection       | `db.<project-ref>.supabase.co:5432`       | ❌ unless IPv4 is enabled — the name resolves **only** to an `AAAA` record (`ENODATA` for `A`), which produces `P1001 Can't reach database server` |
| Session-mode pooler     | `aws-0-<region>.pooler.supabase.com:5432` | ✅ supports interactive `$transaction`, DDL, `migrate`, `db push`, `db pull` — **this is what this app uses**                                      |
| Transaction-mode pooler | `aws-0-<region>.pooler.supabase.com:6543` | ⚠️ requires `?pgbouncer=true` and does **not** support interactive `$transaction`, which checkout and order creation rely on                       |

Two rules that produce a misleading error when broken:

- **The pooler username must include the project ref:** `postgres.<project-ref>`, not `postgres`.
  With the bare role name the pooler answers `P1000 … credentials for \`postgres\` are not valid`,
which reads exactly like a wrong password. `src/config/env.validation.ts` now rejects that shape
  at boot, before any connection attempt.
- **Percent-encode special characters in the password.** `@ : / ? # [ ] %` inside the userinfo part
  silently truncate or shift the parsed credential. Note also that `ConfigModule` is configured
  with `expandVariables`, so a `$` in a password would be treated as a variable reference — prefer
  alphanumeric passwords or escape them.

Enable IPv4 for the direct host only if you specifically need it
(Dashboard → Settings → Infrastructure → IPv4); otherwise keep both connection strings on the
session pooler, which is what `.env.example` documents.

---

## Configuration

Every variable is documented in [`.env.example`](.env.example). The important ones:

| Variable                                            | Notes                                                                                                                                                                        |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                                      | **Session-mode pooler** (`aws-0-<region>.pooler.supabase.com:5432`) with username `postgres.<project-ref>` — used by the app at runtime; supports interactive `$transaction` |
| `DIRECT_URL`                                        | Same session pooler endpoint — used by `prisma migrate`, `db push` and `db pull` (the direct `db.<ref>.supabase.co` host is IPv6-only unless IPv4 is enabled)                |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`           | ≥ 16 chars, random, distinct from each other                                                                                                                                 |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD`                     | Consumed by the admin seed only; leave unset to skip admin creation                                                                                                          |
| `PAYMOB_SECRET_KEY`, `PAYMOB_PUBLIC_KEY`, `PAYMOB_INTEGRATION_ID`, `PAYMOB_HMAC_SECRET`, `APP_URL` | Required to take a real payment; the app refuses to boot without them unless `PAYMENT_PROVIDER=mock`. `PAYMOB_BASE_URL` defaults to `https://accept.paymob.com`. See [`docs/PAYMOB.md`](docs/PAYMOB.md) |
| `REDIS_URL`                                         | Optional — settings/dashboard caches fall back to an in-process TTL cache                                                                                                    |
| `UPLOAD_DRIVER`, `UPLOAD_DIR`, `MAX_UPLOAD_SIZE_MB` | `local` serves files statically under `/uploads/`                                                                                                                            |
| `TEST_DATABASE_URL`                                 | e2e-only throwaway database; name must contain `test`                                                                                                                        |

---

## Layout

```
src/
  main.ts             create → configureApp → listen (nothing else)
  app.setup.ts        configureApp(): prefix, static uploads, helmet, CORS, global
                      pipe/filter/interceptors, shutdown hooks, Swagger, trust proxy
  config/             zod env validation + typed registerAs namespaces (app/auth/paymob/infra/cache)
  prisma/             PrismaModule + PrismaService (DATABASE_URL + DIRECT_URL)
  common/
    decorators/       @Public @OptionalAuth @Roles @CurrentUser @CartToken @Lang @IdempotencyKey
    guards/           ThrottlerBehindProxyGuard → JwtAuthGuard (default-deny) → RolesGuard
    filters/          AllExceptionsFilter → { error: { code, message, details?, requestId, statusCode } }
    interceptors/     RequestId → Logging → ResponseEnvelope ({ data, meta })
    pipes/ dto/ utils/ exceptions/ types/
  modules/            21 feature modules (see below)
  jobs/               expire-unpaid-orders · activate-scheduled-products · purge-expired-tokens
prisma/seed/          idempotent upsert-only seeds (see docs/SEEDS.md)
test/                 e2e harness: setup/db.ts (guard rails), setup/test-app.ts, factories, specs
docs/                 DECISIONS.md · PAYMOB.md · SEEDS.md
```

**Module boundaries.** Controllers are HTTP-only — they bind routes, validate DTOs and call one
service. Services own business rules and Prisma access; mappers own the response shape, so no raw
Prisma model ever leaves the API. Cross-module dependencies flow one way; where two modules needed
each other the shared logic was extracted into a third service instead of `forwardRef`
(e.g. `OrderStatusService`, `StockReservationService`, `PricingService`).

### Invariants and where they are enforced

| Invariant                                     | Enforced by                                                                                                                                                                               |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Totals come from the server, never the client | `PricingService` + `ValidationPipe({ whitelist, forbidNonWhitelisted })` — an extra `totalCents` in a body is a 400                                                                       |
| No overselling                                | `StockReservationService` (conditional update on `availableStock`) + DB `CHECK` constraints + append-only `StockChange` ledger                                                            |
| No illegal status change                      | `OrderStatusService` + pure `order-state-machine.service.ts` (`ALLOWED_TRANSITIONS`, `stockEffectFor`)                                                                                    |
| Payment is real                               | HMAC over **raw body bytes**, server-side amount comparison, idempotent webhook handling, cash orders unverifiable by the online webhook, sandbox double unable to activate in production |
| No credential leakage                         | argon2id hashes, hashed refresh tokens with rotation + family revocation, mappers without `passwordHash`/`tokenHash`                                                                      |
| Account enumeration is impossible             | Unknown email and wrong password return byte-identical responses                                                                                                                          |

---

## API surface

All routes are under `/api/v1`. Admin routes are `/admin/...` and require `@Roles(ADMIN)`.

**Public** `health` (+ `health/ready`), `auth/register|login|refresh|logout|claim-account`,
`products` (`:idOrSlug` accepts UUID or slug, `:id/recommendations`), `categories`, `offers`,
`discounts` (+ `discounts/products`), `shipping/zones`, `settings/public`, `orders/track`
(order number **+** buyer email), `payments/paymob/webhook` (HMAC-verified provider callback),
`cart/*` (guest carts via `@OptionalAuth` + `X-Cart-Token`).

**Authenticated customer** `me` (profile, `PATCH`, `summary`, `password`, `sessions`),
`me/addresses` (CRUD + `:id/default`), `me/wishlist`, `cart` (items, coupon, merge, clear),
`checkout/preview` and `checkout`, `orders` (list, `:id`, `:id/tracking`, `:id/payment-status`,
`reorder`, `address`, `cancel`), `payments/paymob/create`, `payments/paymob/status/:orderId`,
`auth/sessions`.

**Admin** `admin/products` (CRUD, `status`, `promo`, `duplicate`, `bulk`, image reorder/primary/delete),
`admin/categories`, `admin/discounts`, `admin/offers`, `admin/coupons` (+ `:id/redemptions`),
`admin/inventory` (+ `summary`, `adjust`, `:productId/movements`), `admin/shipping/zones`,
`admin/orders` (list, detail, `status`, `shipping`, `address`), `admin/settings`,
`admin/uploads/image|file`, `admin/dashboard`, `admin/customers` (+ `:id`).

Responses are enveloped: `{ data, meta }` on success, `{ error: { code, message, details?,
requestId, statusCode } }` on failure, with stable `code` values (`VALIDATION_FAILED`,
`UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `INSUFFICIENT_STOCK`, `COUPON_INVALID`,
`INVALID_STATUS_TRANSITION`, `SERVICE_BUSY`, `THROTTLING`, `INTERNAL`). `SERVICE_BUSY` (503) is
returned when a request was valid but the app could not serve it right now — an interactive
transaction ran out of its time budget, the connection pool refused another client, or the database
was unreachable — and nothing was written, so the same request can be retried safely. Rate limits:
100/min globally and 10/min on order tracking and on starting a payment. The Paymob callback is
never throttled — a `429` there reads as a failing merchant, so its HMAC is the only gate.

---

## Testing

```bash
npm test                # unit specs, colocated next to the files they test
npm run test:cov        # coverage
npm run test:e2e        # HTTP specs in test/ — requires TEST_DATABASE_URL
```

- **Unit** (`src/**/*.spec.ts`, 18 suites / 177 cases — all executed and passing on this machine once
  the runner prerequisite in the status table is met; on a box without the MSVC runtime `npm test`
  fails before running anything, so a pass count there means nothing): Jest 30 + ts-jest in **ESM mode**
  (`--experimental-vm-modules`, `extensionsToTreatAsEsm`, `useESM`, a per-transform `tsconfig`
  override, and `moduleNameMapper` to strip the `.js` suffix). Services are tested with a mocked
  `PrismaService`, so the suite needs no database. The suites that exist today: `pricing.service`
  (discount/offer/coupon precedence, rounding, clamping), `stock-reservation.service`
  (reserve/release/dispatch and the no-overselling race), `inventory.service` (the admin read
  paths: a derived stock state resolved in SQL _before_ pagination so the page and `meta.total`
  agree, an explicit `status` kept alongside the state filter, the per-product low threshold, the
  `dryRun` and negative-adjustment guards), `order-state-machine.service`
  (transitions and their declared stock effects), `order-status.service` (the single transition
  entry point: illegal edges rejected before any transaction opens, the conditional-claim race,
  COD cash collected on accept, and open payment intentions being closed as FAILED when the order
  is cancelled or refunded), `orders.service` (the shipping-zone gate on an address correction and
  the edit window that runs in front of it), `checkout.service` (order creation and pricing
  re-evaluation), `payments.service` and `paymob-hmac.service` (webhook verification,
  idempotency, amount/currency mismatch rejection, confirming an order whose payment was retried,
  the cash-order refusal), `response-envelope.interceptor` (the `{ data, meta }` shape and the
  `@Redirect()` payload it must not wrap), `all-exceptions.filter` (the error envelope's stable codes
  — that a genuine 5xx masks to `INTERNAL` while an unnamed framework 4xx keeps its status and real
  message rather than lying about a server fault), `uploads.service` (magic-byte validation),
  `dashboard.service` and `customers.service` (read-only aggregation — the dashboard case pins the
  SQL-decided low-stock set and asserts that nothing is filtered out after `take`), `roles.guard`,
  `configuration` (env → typed values: numeric coercion, the empty-value fallback, and the schema
  defaults the factories must supply because they read raw `process.env`), `env.validation`
  (the Supabase pooler URL rules — username form and transaction-pooler port), and
  `expire-unpaid-orders.job`.
  **Runner note:** the suite does run, but only where `unrs-resolver`'s native binding can load — see
  prerequisite 1 in the status table. A machine without the MSVC runtime does not fail tests, it
  fails to start, which is easy to misread as "the specs are broken" when they are merely unrun.
  `argon2`/token-rotation behaviour is **only** exercised by the e2e specs below, which is why
  running them matters.
- **e2e** (`test/*.e2e-spec.ts`): boots the **same `configureApp()` pipeline** as production
  against `TEST_DATABASE_URL`, truncates + re-seeds base data per run, and builds fixtures with
  factories (`test/setup/factories/{user,product,order}.factory.ts`) that reuse the app's real
  argon2 parameters and the real seed modules, so fixtures cannot drift from production behaviour.
  `auth.e2e-spec.ts` covers register/login/me/refresh-rotation/reuse-revocation;
  `security.e2e-spec.ts` covers default-deny, the admin route matrix (401 → 403 → 200), order
  ownership, draft-product invisibility, DTO whitelisting, throttling, and absent secret fields.
  **The harness is deliberately fail-closed** — see `test/setup/db.ts`: it requires
  `TEST_DATABASE_URL`, requires the database name to contain `test`, and refuses a host/path that
  matches `DATABASE_URL`.
- Nothing was skipped, disabled or weakened to reach a green run; `strict` is on.

## Seeds

`npm run seed` (`prisma/seed/seed.ts`) compiles with `tsconfig.seed.json` and runs
`node dist-seed/seed.js`. It is **idempotent** — every seed upserts by natural key and deletes
nothing, so it is safe to re-run. Contents: settings, 27 shipping zones, categories, 5 products,
discounts/offers, coupons, and the admin account from `ADMIN_EMAIL`/`ADMIN_PASSWORD`. Details and
the exact data: [`docs/SEEDS.md`](docs/SEEDS.md).

## Scripts

| Command                                        | Purpose                                                                  |
| ---------------------------------------------- | ------------------------------------------------------------------------ |
| `npm run start:dev` / `start:prod`             | watch mode / `node dist/main`                                            |
| `npm run build`                                | `nest build` → `dist/`                                                   |
| `npx tsc -p tsconfig.json --noEmit`            | typecheck everything, including tests and seeds                          |
| `npm run lint`                                 | `oxlint --type-aware src/ test/ prisma/`                                 |
| `npm run format`                               | Prettier over `src/` and `test/`                                         |
| `npm run seed`                                 | compile + run idempotent seeds                                           |
| `npm run db:check`                             | `prisma migrate status` — read-only connectivity + migration-state check |
| `npx prisma validate` / `generate` / `db push` | schema checks, client generation, apply schema                           |

## Operational notes

- **Graceful shutdown:** `app.enableShutdownHooks()` plus `PrismaService`'s exit hooks disconnect
  the client, so in-flight requests finish before the pool closes.
- **Jobs are idempotent sweeps on `@Interval` (≥ 60 s), not cron expressions** — no timezone
  assumption, and a missed run self-heals on the next tick.
- **Cron/logging:** requests carry a `requestId` that appears in logs and in every error payload,
  which is how a support ticket maps to a server log line.
- Static product images are served by the app itself under `/uploads/` when `UPLOAD_DRIVER=local`;
  put a CDN or object storage in front for production.

## License

UNLICENSED — private project code.
