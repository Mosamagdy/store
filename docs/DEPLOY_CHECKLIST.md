# Deploy checklist (production)

## Env vars (must)

| Variable | App | Production value |
|----------|-----|------------------|
| `IS_PROD` / `NODE_ENV` | backend | `true` / `production` |
| `CORS_ORIGINS` | backend | Exact storefront + admin HTTPS origins (comma-separated). **No localhost.** Mismatch here breaks cookies + SSE. |
| `STOREFRONT_URL` | backend | Public storefront origin for revalidation + links. **HTTPS, no loopback.** |
| `FRONTEND_URL` | backend | Admin origin. |
| `APP_URL` | backend | Public API origin (Paymob webhooks call this). |
| `NEXT_PUBLIC_API_URL` | storefront | `https://<api>/api/v1` — **required at build**; no localhost. |
| `NEXT_PUBLIC_SITE_URL` | storefront | Canonical/OG/sitemap origin. |
| `REVALIDATION_SECRET` | backend + storefront | Same long random string on both (≥32 chars, not `change-me`). |
| `REDIS_URL` | backend | Shared Redis for throttles, SSE pub/sub, BullMQ, locks. |
| `JWT_*_SECRET` | backend | ≥48 random chars each. |
| `STREAM_TICKET_SECRET` | backend | Long random; admin SSE tickets. |
| `PAYMENT_PROVIDER` | backend | `paymob` only (never `mock`). |
| `PAYMOB_*` | backend | **Live** keys (no `test_`). Integration IDs, HMAC. |
| `ADMIN_API_URL` | admin build | HTTPS API `/api/v1`. Never set `ADMIN_ALLOW_LOOPBACK_API` in real prod. |
| `UPLOAD_DRIVER` | backend | Prefer `s3`. `local` refused unless `ALLOW_LOCAL_UPLOADS_IN_PROD=true` (emergency only). |
| `SSE_MAX_PER_IP` | backend | Max concurrent **catalogue** EventSource connections per client IP. **Default `40`** (carrier NAT / office friendly). Exceeded → HTTP **429**; storefront falls back to `/products/sync` polling. |
| `SSE_MAX_GLOBAL` | backend | Max concurrent catalogue SSE connections process-wide. **Default `2000`**. Exceeded → HTTP **503**. |
| `SSE_ADMIN_MAX_PER_IP` / `SSE_ADMIN_MAX_GLOBAL` | backend | Optional admin-stream caps (defaults 20 / min(500, SSE_MAX_GLOBAL)). |
| `trust proxy` | backend | Nest sets Express `trust proxy = 1` in `app.setup.ts` so `req.ip` and `ThrottlerBehindProxyGuard` use the **leftmost** `X-Forwarded-For` hop. Put exactly one trusted reverse proxy (nginx / Supabase edge) in front; do not leave the API directly on the public internet with spoofable `X-Forwarded-For`. |

### Rate limits & 429 behaviour (storefront)

- Public catalogue: list **600/min**, detail **1200/min** per real client IP (same trust-proxy rules).
- A catalogue **429** must not brick pages: list APIs return empty/cached fallback; PDP retries once then shows an Arabic “server busy — retry” screen (not 404). SSE **429/503** → storefront switches to 30s polling (paused when the tab is hidden).

Paymob dashboard: webhook URL = `{APP_URL}/{API_PREFIX}/payments/paymob/webhook` (exact path from backend), return/callback URLs = storefront checkout success/fail pages. HMAC must match `PAYMOB_HMAC_SECRET`.

## Deploy order

1. **Backup** Postgres (logical dump) + note Redis optional.
2. `prisma migrate deploy` against production (additive only).
3. **Manual concurrent indexes** (autocommit, not in a txn):
   - `psql "$DIRECT_URL" -v ON_ERROR_STOP=1 -f prisma/manual/product_search_trgm_concurrent.sql`
   - `psql "$DIRECT_URL" -v ON_ERROR_STOP=1 -f prisma/manual/hot_indexes_concurrent.sql`
4. Start **backend** (health `/api/v1/health` or equivalent).
5. Start **storefront** + **admin**.
6. Warm catalogue: hit `/products`, `/categories`, homepage.
7. Smoke: admin login (cookie), create draft→LIVE product, confirm storefront SSE/list update; place test order on staging.

## Health checks

- Backend process up, Redis ping OK, DB migrate status OK.
- `GET /products/sync` returns `{ version }`.
- Storefront `POST /api/revalidate` without secret → 401/403; with secret → 200.
- Admin ticket `POST /admin/stream/ticket` with ADMIN JWT → 200.

## Rollback

1. Stop new app instances; keep previous image/revision.
2. **Do not** reverse additive migrations in panic — restore DB from backup if schema deploy was bad.
3. Re-point traffic to previous backend + storefront builds.
4. Invalidate CDN/storefront cache if needed.

## Human-only after deploy

Rotate all secrets if this checklist was practiced with placeholders; provision real Postgres/Redis; one small live Paymob transaction; monitor RSS/SSE for the first week.
