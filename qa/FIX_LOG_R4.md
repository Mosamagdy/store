# Round-4 fix log

Branch: `full-test` (per-app git repos).

| ID | Symptom | Root cause | Commit | Test / evidence |
|----|---------|------------|--------|-----------------|
| R4-0001 | Soft-deleted/missing product HTML returned 200/404 instead of **410**/**404** | `cacheComponents: true` overwrites `NextResponse.rewrite(..., { status })` with prerendered page 200 (Next #101590). Fix: Route Handlers return status; proxy only rewrites. Clean rebuild with baked `NEXT_PUBLIC_API_URL`. | storefront `938242f` | `product-gone-cache.test.mjs`; Playwright `e2e/product-http-status.prod.spec.ts` **3/3 PASS**; `qa/evidence/r4/http-status.txt` |
| R4-0002 | Checkout 503 under contention had no client retry / no `Retry-After` | Storefront single-shot placeOrder; filter omitted Retry-After | storefront bundled in `938242f`; backend `e68bcde` | `checkout-busy-retry.test.mjs`; filter spec Retry-After |
| R4-0003 | Admin prod build blocked on loopback HTTP API | QA-0071 HTTPS-only gate | admin `5d0932d` | `ADMIN_ALLOW_LOOPBACK_API=1` for local harness |
| R4-PORT | Foreign Nest on :3001 → remote PG | Do not touch; harness-guard aborts non-loopback / :3001 | — | `qa/harness-guard.mjs` |

## Build commits used for R4 evidence

| App | Commit | Notes |
|-----|--------|-------|
| backend | `e68bcde` (Retry-After) on top of `b42b4f9` | rebuilt `dist` before serve |
| storefront | `938242f` | `rm -rf .next` then `next build` with API/SITE URLs |
| admin | `5d0932d` + prior `2d692ef` tree | rebuilt with `ADMIN_ALLOW_LOOPBACK_API=1` |

## Decisions

1. Never send traffic to :3001; services on 3000 / 3011 / 4201 / 3999 only.
2. Gone/missing must be Route Handlers under `cacheComponents` — not prerendered pages.
3. Admin HTTPS bake-in remains default; loopback opt-in only for local full-cycle.
