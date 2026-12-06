# Storefront PERFORMANCE log

Branch: `full-test`. Local stack: API `:3000`, storefront `:3011`, admin `:4201`. Never `:3001`. Never `backend/.env`.

Targets (mobile Lighthouse, median of runs): Performance ≥ 0.85, LCP < 2.5s, TBT < 300ms, CLS < 0.1, first-load JS < 150 kB/route, INP < 200ms.

## Method
- Quiet machine; production `rm .next` + `next build` before each measurement window.
- Mobile Lighthouse ×5 median per route; one additional run with CPU throttling disabled.
- Raw JSON under `qa/evidence/perf/`.
- One commit per optimization: `perf(PF-xxxx): …` with before/after numbers.

## Baseline evidence (pre-change)

### LCP (from R4 lh-home-2)
- Element: hero `img` for featured product «منتج آر3 رقم 42» (`luxury_beauty_and_wellness_botanic.webp` via `/_next/image`)
- Selector: `div.lg:col-span-5 > div.w-full > a.relative > img.object-cover` (mobile top≈662 — text column first)
- Breakdown (insight): TTFB 8.5ms · resourceLoadDelay 89ms · loadDuration 30ms · **elementRenderDelay 1102ms**
- Wrong preload in root layout: static `luxury_minimalist_…webp` (not the LCP URL); header logo also `priority`

### Main thread / TBT (R4 median)
- Perf **0.54** · LCP **~5018ms** · TBT **~1770ms** · CLS ~0
- Bootup hot: `3794-*.js` (~596ms scripting), webpack, `4bd1b696-*.js`
- Root hydration: AuthProvider + CartProvider + RealtimeSyncProvider (SSE on `/`) + WebVitals + Sentry
- Client `@/lib/api` barrel pulls zod via cart product mapper

### Planned fix order
1. PF-0001 LCP: hero image first on mobile, drop wrong preload, demote logo priority
2. PF-0002 Defer SSE until idle / interaction
3. PF-0003 Defer auth/cart bootstrap off critical path
4. PF-0004 Dynamic-import below-fold home sections
5. PF-0005 Defer metrics + trim speculation competition
6. PF-0006 Slim first-load JS (optimizePackageImports, reduce client islands)
7. PF-0007 Derive featured from products list (cut redundant fetch)

---


## Baseline (clean rebuild `938242f` + e2e tsconfig exclude, 2026-11-26)

Home mobile ×5 (`qa/evidence/perf/baseline-home-*.json`):

| Run | Perf | LCP ms | TBT ms | CLS | LCP node |
|-----|------|--------|--------|-----|----------|
| 1 | 0.62 | 4799 | 868 | 0 | منتج آر3 رقم 42 |
| 2 | 0.74 | 4063 | 525 | ~0 | same |
| 3 | 0.70 | 4033 | 709 | ~0 | same |
| 4 | 0.65 | 4421 | 859 | ~0 | same |
| 5 | 0.61 | 4994 | 872 | 0 | same |
| **Median** | **0.65** | **4421** | **859** | **~0** | hero featured img |
| CPU×1 | 0.96 | 2714 | 15 | — | separates slow machine vs heavy page |

R4 prior median was 0.54 / ~5.0s / ~1.8s (noisier machine / colder cache).


## PF-0001 — LCP discovery (hero first, drop wrong preload, demote logo)
Commit: (pending) `perf(PF-0001)`
Changes: hero image DOM-first on mobile; remove static `luxury_minimalist` preload; logo `fetchPriority=low`; drop speculation prerender list; exclude `e2e` from tsconfig.
Home median of 3 (`qa/evidence/perf/pf0001-home-summary.json`):

| | Perf | LCP ms | TBT ms | CLS |
|--|------|--------|--------|-----|
| Before | 0.65 | 4421 | 859 | ~0 |
| After | **0.90** | **2358** | 314 | 0 |

LCP node shifted to hero H1 (top≈360). Keep (TBT still slightly over 300).

## PF-0001 … PF-0008 results (see PERF_REPORT.md)

| Step | Home Perf | LCP | TBT | Notes |
|------|-----------|-----|-----|-------|
| Baseline | 0.65 | 4421 | 859 | prod webpack, no turbopack |
| PF-0001 | **0.90** | **2358** | 314 | LCP=H1; keep |
| After PF-0004 (regress) | 0.68 | 4068 | 796 | RSC dynamic() hurt |
| After PF-0005 revert | 0.62 | 4413 | 924 | |
| Warm cache | 0.70 | 3916 | 705 | |
| PF-0008 final | **0.74** | **3704** | **554** | still short of 0.85 |
| CPU×1 final | 0.85 | 4361 | 81 | LCP network-bound |

Autocannon home c50: p50 126ms p99 9.6s, 94 timeouts; RSS 114→2438 MB.

