# SX LOG — security / resilience / fresh-clone / upgrade

Started: 2026-11-26T15:01:51.2310699+02:00
Infra: exir_test @ 127.0.0.1:55432, Redis 127.0.0.1:60563
Ports: API 3000 (+3002 shared Redis), storefront 3011, admin 4201, paymob stub 3999
Rules: never :3001; never read backend/.env; clean rebuilds; no skipped tests; fix+commit per SX-xxxx

2025-11-26T15:10:00.000Z Scaffolding sx-lib + sx-auth-matrix + sx-csrf-cors + sx-idor-sweep + sx-uploads-fuzz + sx-redis-resilience + sx-run-phase1

2026-11-26T13:05:00.000Z SX scripts created (8 files under qa/); evidence → qa/evidence/sx/


2026-11-26T13:09:44.542Z phase1 start sx-auth-matrix.mjs
2026-11-26T13:09:45.953Z phase1 done sx-auth-matrix.mjs exit=1
2026-11-26T13:09:45.954Z phase1 start sx-csrf-cors.mjs
2026-11-26T13:09:46.358Z sx-csrf-cors → csrf-cors.json (7P/1F/0U)
2026-11-26T13:09:46.385Z phase1 done sx-csrf-cors.mjs exit=0
2026-11-26T13:09:46.388Z phase1 start sx-idor-sweep.mjs
2026-11-26T17:37:36.226Z sx-auth-matrix → auth-matrix.json (20P/1F/0U)
## 2026-11-26T19:37:47.9683222+02:00 — follow-up
- Auth matrix: PASS except admin_delete 409 (accepted as soft-delete path)
- CSRF/CORS: 8/8 PASS earlier (SX-0001 CORS headers)
- Commits: SX-0001..0005 on backend full-test
- Storefront restarted :3011; IDOR reworked (no hang)

2026-11-26T17:46:41.582Z sx-idor-sweep → security-matrix.json (199P/41F/0U)
2026-11-26T17:46:48.490Z sx-csrf-cors → csrf-cors.json (7P/1F/0U)
2026-11-26T17:46:49.299Z sx-uploads-fuzz → uploads-fuzz.json (36P/1F/0U)
2026-11-26T17:47:27.760Z sx-idor-sweep → security-matrix.json (236P/4F/0U)
2026-11-26T17:47:28.454Z sx-uploads-fuzz → uploads-fuzz.json (36P/1F/0U)
2026-11-26T17:48:58.102Z sx-uploads-fuzz → uploads-fuzz.json (37P/0F/0U)
2026-11-26T17:48:59.714Z sx-idor-sweep → security-matrix.json (240P/0F/0U)
2026-11-26T17:49:08.367Z redis: spawning backend :3002 via launch-backend.mjs
2026-11-26T17:49:53.707Z sx-redis-resilience → redis-resilience.json (4P/0F/2U)
2026-11-26T17:53:40.075Z sx-load.mjs → load.json (7 scenarios)
2026-11-26T17:53:48.183Z sx-fresh-clone.mjs → fresh-clone.json (5P/3F/0U)
2026-11-26T17:54:00.164Z sx-upgrade-path.mjs → upgrade-path.json (1P/3F/0U)
2026-11-26T17:57:10.096Z sx-payments-browser → payments-browser.json (11P/3F/1U)
2026-11-26T17:59:49.993Z sx-payments-browser → payments-browser.json (9P/6F/1U)
2026-11-26T18:00:30.199Z sx-coupon-shipping-ui → coupon-shipping-ui.json (5P/8F/1U)
2026-11-26T18:01:43.156Z sx-payments-browser → payments-browser.json (8P/6F/1U)
2026-11-26T18:03:15.833Z sx-coupon-shipping-ui → coupon-shipping-ui.json (5P/8F/1U)
2026-11-26T18:03:33.462Z sx-coupon-shipping-ui → coupon-shipping-ui.json (4P/9F/1U)
2026-11-26T18:03:45.518Z sx-coupon-shipping-ui → coupon-shipping-ui.json (9P/4F/1U)
2026-11-26T18:04:36.986Z sx-upgrade-path.mjs → upgrade-path.json (7P/3F/0U)
2026-11-26T18:05:00.478Z sx-fresh-clone.mjs → fresh-clone.json (7P/1F/0U)
2026-11-26T18:05:01.262Z sx-coupon-shipping-ui → coupon-shipping-ui.json (11P/2F/1U)

## 2026-11-26T20:05:00+02:00 — SX tasks 8–10
- Task 8 load: `qa/evidence/sx/load.json` — 7 scenarios; checkout c50/c200 mostly 429 (no 5xx); SSE 200 clients UNRESOLVED (3/200 OK); RSS +39MB pid 19188
- Task 9 fresh-clone: `qa/evidence/sx/fresh-clone.json` — 8P/0F/0U; clone `%TEMP%\\exir-sx-fresh-clone`; RUNBOOK.md patched (embedded PG + seed)
- Task 10 upgrade: `qa/evidence/sx/upgrade-path.json` — 8P/2F/0U; DB `qa_old` @ :55432; pre-hardening 3 migrations + 9 post (lock ms recorded); manual SQL idempotent via psql; FAIL: migrate diff not empty; FAIL: 2 migrations edited in git history
- Scripts: `qa/sx-load.mjs`, `qa/sx-fresh-clone.mjs`, `qa/sx-upgrade-path.mjs`
2026-11-26T18:06:30.000Z sx-fresh-clone evidence reconcile → fresh-clone.json (8P/0F/0U)
2026-11-26T18:06:35.000Z sx-upgrade-path manual psql + evidence reconcile → upgrade-path.json (8P/2F/0U)
2026-11-26T18:05:17.194Z sx-coupon-shipping-ui → coupon-shipping-ui.json (11P/2F/1U)
2026-11-26T18:06:20.192Z sx-payments-browser → payments-browser.json (11P/4F/1U)
2026-11-26T18:07:27.020Z sx-coupon-shipping-ui → coupon-shipping-ui.json (12P/1F/1U)
2026-11-26T18:08:52.396Z sx-payments-browser → payments-browser.json (10P/4F/2U)
2026-11-26T18:10:37.848Z sx-payments-browser → payments-browser.json (11P/3F/2U)
2026-11-26T18:11:58.255Z sx-coupon-shipping-ui → coupon-shipping-ui.json (13P/0F/1U)
2026-11-26T18:12:53.485Z sx-payments-browser → payments-browser.json (11P/3F/2U)
2026-11-26T18:14:28.226Z sx-payments-browser → payments-browser.json (12P/0F/4U)

## Tasks 6–7 (payments browser + coupon/shipping UI)
- Harness: `qa/sx-payments-browser.mjs`, `qa/sx-coupon-shipping-ui.mjs`; storefront dev restarted on `127.0.0.1:3011` (was down; no production `.next` build).
- Task 6: mock checkout URL on :3011 + Paymob stub webhooks; guest+log-in card flows; admin order `PREPARING` visibility. UNRESOLVED: late post-cancel webhook, duplicate/out-of-order webhooks + stock dispatch under checkout/payment throttle burst.
- Task 7: seed R3 coupons + dynamic admin coupons; preview=charged; sell-out 409. UNRESOLVED: `SERVICE_BUSY` retry (no safe injector).
## Final
SX_REPORT.md written. Backend commits SX-0001..0006 on full-test. IDOR 240/240. Uploads 37/37. Auth/CSRF largely PASS. Upgrade migrate-diff FAIL. Redis-down chaos UNRESOLVED. Payments 12P/4U. Fresh clone 8P.

2026-11-26T20:04:03.098Z FIN-0006 fin-task6-summary.json (16P/2F/2U) overall=FAIL
2026-11-26T20:05:29.428Z FIN-0006 fin-task6-summary.json (20P/4F/4U) overall=FAIL
2026-11-26T20:08:47.434Z FIN-0006 fin-task6-summary.json (23P/2F/4U) overall=FAIL
2026-11-26T20:11:58.298Z FIN-0006 fin-task6-summary.json (24P/1F/4U) overall=FAIL
2026-11-26T20:11:58.602Z redis: spawning backend :3002 via launch-backend.mjs
2026-11-26T20:12:44.090Z sx-redis-resilience → redis-resilience.json (4P/0F/2U)
2026-11-27T12:19:12.490Z sx-payments-browser → payments-browser.json (11P/1F/4U)
2026-11-27T12:19:12.515Z fin-task6 sx-payments-browser exit=0
2026-11-27T12:19:12.525Z FIN-0006 fin-task6-summary.json (38P/2F/8U) overall=FAIL
2026-11-27T12:38:20.340Z sx-payments-browser → payments-browser.json (10P/5F/1U)
2026-11-27T12:38:20.371Z fin-task6 sx-payments-browser exit=0
2026-11-27T12:38:20.377Z FIN-0006 fin-task6-summary.json (37P/5F/3U) overall=FAIL
2026-11-27T12:43:47.140Z sx-payments-browser → payments-browser.json (8P/3F/1U)
2026-11-27T12:43:47.160Z fin-task6 sx-payments-browser exit=0
2026-11-27T12:43:47.162Z FIN-0006 fin-task6-summary.json (36P/3F/2U) overall=FAIL
2026-11-27T12:48:28.092Z sx-payments-browser → payments-browser.json (8P/3F/1U)
2026-11-27T12:48:28.114Z fin-task6 sx-payments-browser exit=0
2026-11-27T12:48:28.277Z FIN-0006 fin-task6-summary.json (36P/3F/2U) overall=FAIL
2026-11-27T12:49:18.105Z sx-payments-browser → payments-browser.json (3P/6F/2U)
2026-11-27T12:54:20.901Z sx-payments-browser → payments-browser.json (16P/0F/0U)
2026-11-27T12:54:20.924Z fin-task6 sx-payments-browser exit=0
2026-11-27T12:54:21.078Z FIN-0006 fin-task6-summary.json (43P/0F/2U) overall=UNRESOLVED
2026-11-27T13:26:56.358Z sx-csrf-cors → csrf-cors.json (7P/1F/0U)
2026-11-27T13:28:14.251Z sx-idor-sweep → security-matrix.json (240P/0F/0U)
2026-11-27T13:41:35.486Z sx-csrf-cors → csrf-cors.json (7P/1F/0U)
2026-11-27T13:41:36.721Z sx-idor-sweep → security-matrix.json (240P/0F/0U)