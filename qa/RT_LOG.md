# 










Realtime hop log (RT)

Trace for ONE admin product create → storefront DOM without reload.
Local stack only: `exir_test` PG + RedisMemoryServer; ports 3000 / 3011 / 4201 / 3999. Never :3001.

## H0 — Environment (proven 2026-11-26)

| Hop | Hypothesis | Test | Result |
|-----|------------|------|--------|
| H0a | Backend live on :3000 with infra Redis | `Get-NetTCPConnection 3000`; create product | PASS — 201 LIVE + `publishedAt` set |
| H0b | Storefront on :3011 | port listen | FAIL initially (not running) — rebuild required |
| H0c | `.env.test` CORS/STOREFRONT target harness ports | read CORS_ORIGINS / STOREFRONT_URL | **FAIL** — CORS=`:3001,:4200`; STOREFRONT_URL=`:3001` (harness uses 3011/4201) |

## H1 — Admin create → LIVE

| Hypothesis | Test | Result |
|------------|------|--------|
| POST `/admin/products` with `status:LIVE` yields LIVE + publishedAt | create via API | **PASS** — `created_status=LIVE publishedAt=2026-11-26T12:59:29Z` |

## H2 — After commit: `product.updated` + catalogVersion

| Hypothesis | Test | Result |
|------------|------|--------|
| Publish happens after commit | `curl -N /stream/catalog` during create | **PASS** — received `product.updated` then `catalog.version` (v24→v25) within same second |
| Payload shape | inspect SSE data | **PASS (wire)** — `{id,productId,slug,basePriceCents,status,stockStatus,stockLeft}` |
| Revalidate client runs | backend log | **FAIL** — `StorefrontRevalidateClient` fetch failed (STOREFRONT_URL=:3001 down) |

## H3 — Redis pub/sub → SSE fan-out

| Hypothesis | Test | Result |
|------------|------|--------|
| Same-process SSE receives event | curl -N during create | **PASS** (events duplicated once via local+Redis echo — acceptable) |

## H4 — Browser EventSource / proxy / compression / CORS

| Hypothesis | Test | Result |
|------------|------|--------|
| CSP / BFF buffering | storefront connects direct to API `/api/v1/stream/catalog` (not Next proxy) | N/A for BFF; CSP needs API origin baked at build |
| CORS allows storefront :3011 | CORS_ORIGINS | **FAIL** — only :3001/:4200 listed → browser EventSource blocked |
| `compression()` may buffer `text/event-stream` | code review `app.setup.ts` | **RISK** — default filter matches `text/*`; fix: skip event-stream |

## H5 — SSE payload ↔ storefront parser contract

| Hypothesis | Test | Result |
|------------|------|--------|
| Storefront expects `{type,payload}` in `data` | read `RealtimeSyncProvider.applyEvent` | **FAIL** — named SSE sends bare payload; client reads `data.payload` → `{}` and ignores `event.type` |
| Price field name | payload `basePriceCents` vs client `priceCents` | **FAIL** — mismatch |
| Admin Angular parser | `AdminStreamService` wraps `(type, JSON.parse(data))` | PASS (admin side) |

## H6 — Delta store cannot insert new products

| Hypothesis | Test | Result |
|------------|------|--------|
| `getLiveProductsList` only maps/filters existing SSR list | code | **FAIL by design** — new LIVE id never appears without `router.refresh()` / refetch |

## H7 — Cache revalidation

| Hypothesis | Test | Result |
|------------|------|--------|
| Backend revalidate hits storefront | log + STOREFRONT_URL | **FAIL** — wrong port |
| Tags include `products` (+ need `catalog`) | DomainEventsService | PARTIAL — missing `catalog` tag used by `getProducts` |
| CatalogueCacheService bust | `bustAll` on catalogue bump | PASS (called); versioned keys also isolate |

## H8 — Search probe

| Hypothesis | Test | Result |
|------------|------|--------|
| Probe uses `?search=` | realtime-latency.mjs | **FAIL** — API expects `q`; `search` → 400 VALIDATION_FAILED |
| `?q=<exact nameEn>` finds LIVE product | live probe | **PASS** — 1 hit immediately |

## Fix order
1. CORS + STOREFRONT_URL harness ports; skip SSE compression; revalidate `catalog` tag
2. Storefront SSE parser + debounced `router.refresh` for membership
3. Contract tests + permanent Playwright realtime suite
4. Rebuild storefront with API `:3000`; measure p50/p95

## H9 � Follow-up (after PF-* + rebuild flaps)
- Prod DOM create latency once: **414ms** (sse open, inject path) � qa/evidence/rt-debug-dom.png
- Inject failures under load: **429 THROTTLING** on GET /products/:slug ? RT-0006 SkipThrottle
- PF-0002 defers SSE =2.5s; tests must wait after goto
- next build NFT/ENOENT + process kills left incomplete .next; next start crashed under refresh storms
- Backend must run PORT=3000 explicitly (leftover PORT=3011 from storefront poisoned launch-backend)







Realtime hop log (RT)

Trace for ONE admin product create → storefront DOM without reload.
Local stack only: `exir_test` PG + RedisMemoryServer; ports 3000 / 3011 / 4201 / 3999. Never :3001.

## H0 — Environment (proven 2026-11-26)

| Hop | Hypothesis | Test | Result |
|-----|------------|------|--------|
| H0a | Backend live on :3000 with infra Redis | `Get-NetTCPConnection 3000`; create product | PASS — 201 LIVE + `publishedAt` set |
| H0b | Storefront on :3011 | port listen | FAIL initially (not running) — rebuild required |
| H0c | `.env.test` CORS/STOREFRONT target harness ports | read CORS_ORIGINS / STOREFRONT_URL | **FAIL** — CORS=`:3001,:4200`; STOREFRONT_URL=`:3001` (harness uses 3011/4201) |

## H1 — Admin create → LIVE

| Hypothesis | Test | Result |
|------------|------|--------|
| POST `/admin/products` with `status:LIVE` yields LIVE + publishedAt | create via API | **PASS** — `created_status=LIVE publishedAt=2026-11-26T12:59:29Z` |

## H2 — After commit: `product.updated` + catalogVersion

| Hypothesis | Test | Result |
|------------|------|--------|
| Publish happens after commit | `curl -N /stream/catalog` during create | **PASS** — received `product.updated` then `catalog.version` (v24→v25) within same second |
| Payload shape | inspect SSE data | **PASS (wire)** — `{id,productId,slug,basePriceCents,status,stockStatus,stockLeft}` |
| Revalidate client runs | backend log | **FAIL** — `StorefrontRevalidateClient` fetch failed (STOREFRONT_URL=:3001 down) |

## H3 — Redis pub/sub → SSE fan-out

| Hypothesis | Test | Result |
|------------|------|--------|
| Same-process SSE receives event | curl -N during create | **PASS** (events duplicated once via local+Redis echo — acceptable) |

## H4 — Browser EventSource / proxy / compression / CORS

| Hypothesis | Test | Result |
|------------|------|--------|
| CSP / BFF buffering | storefront connects direct to API `/api/v1/stream/catalog` (not Next proxy) | N/A for BFF; CSP needs API origin baked at build |
| CORS allows storefront :3011 | CORS_ORIGINS | **FAIL** — only :3001/:4200 listed → browser EventSource blocked |
| `compression()` may buffer `text/event-stream` | code review `app.setup.ts` | **RISK** — default filter matches `text/*`; fix: skip event-stream |

## H5 — SSE payload ↔ storefront parser contract

| Hypothesis | Test | Result |
|------------|------|--------|
| Storefront expects `{type,payload}` in `data` | read `RealtimeSyncProvider.applyEvent` | **FAIL** — named SSE sends bare payload; client reads `data.payload` → `{}` and ignores `event.type` |
| Price field name | payload `basePriceCents` vs client `priceCents` | **FAIL** — mismatch |
| Admin Angular parser | `AdminStreamService` wraps `(type, JSON.parse(data))` | PASS (admin side) |

## H6 — Delta store cannot insert new products

| Hypothesis | Test | Result |
|------------|------|--------|
| `getLiveProductsList` only maps/filters existing SSR list | code | **FAIL by design** — new LIVE id never appears without `router.refresh()` / refetch |

## H7 — Cache revalidation

| Hypothesis | Test | Result |
|------------|------|--------|
| Backend revalidate hits storefront | log + STOREFRONT_URL | **FAIL** — wrong port |
| Tags include `products` (+ need `catalog`) | DomainEventsService | PARTIAL — missing `catalog` tag used by `getProducts` |
| CatalogueCacheService bust | `bustAll` on catalogue bump | PASS (called); versioned keys also isolate |

## H8 — Search probe

| Hypothesis | Test | Result |
|------------|------|--------|
| Probe uses `?search=` | realtime-latency.mjs | **FAIL** — API expects `q`; `search` → 400 VALIDATION_FAILED |
| `?q=<exact nameEn>` finds LIVE product | live probe | **PASS** — 1 hit immediately |

## Fix order
1. CORS + STOREFRONT_URL harness ports; skip SSE compression; revalidate `catalog` tag
2. Storefront SSE parser + debounced `router.refresh` for membership
3. Contract tests + permanent Playwright realtime suite
4. Rebuild storefront with API `:3000`; measure p50/p95

## H9 � Follow-up (after PF-* + rebuild flaps)
- Prod DOM create latency once: **414ms** (sse open, inject path) � qa/evidence/rt-debug-dom.png
- Inject failures under load: **429 THROTTLING** on GET /products/:slug ? RT-0006 SkipThrottle
- PF-0002 defers SSE =2.5s; tests must wait after goto
- next build NFT/ENOENT + process kills left incomplete .next; next start crashed under refresh storms
- Backend must run PORT=3000 explicitly (leftover PORT=3011 from storefront poisoned launch-backend)
