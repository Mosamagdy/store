# Round-3 live full-cycle fix log

Branch: `full-test` (backend / storefront / admin-Dashboard-store each have their own git repo).

| ID | Symptom | Root cause | Commit | Test / evidence |
|----|---------|------------|--------|-----------------|
| R3-0001 | `prisma migrate deploy` P3015 | Empty untracked dir `20261125140000_order_number_sequence` (no `migration.sql`) | (removed dir; document) | migrate deploy succeeds |
| R3-0002 | Backend cannot boot: RedisThrottlerStorage DI | Storage only on AppModule providers; forRootAsync could not inject | `0d094e3` `fix(R3-0002)` | `throttling.module.spec.ts`; health OK |
| R3-ENV | System Postgres :5432 needs unknown password | Used embedded-postgres on 55432 + redis-memory-server (Memurai) | — | `qa/preflight.mjs` PASS |
| R3-ENC | Seed failed WIN1252 vs UTF8 Arabic | initdbFlags `--encoding=UTF8 --locale=C` | start-infra.mjs | seed + seed-r3 OK |
| R3-0003 | Coupon `usageLimit=1` race returned HTTP 500 INTERNAL | PG deadlock `40P01` during `Coupon FOR UPDATE` after product stock UPDATE; Prisma surfaces as P2010; unhandled → INTERNAL | `b42b4f9` `fix(R3-0003)` | filter + redemption + checkout unit tests; live race → `http500=0` (503/429 only) in `qa/evidence/api-cycle.json` |
| R3-PORT | Harness almost hit :3001 | A second Nest process on :3001 holds **remote** Postgres connections | Decision: never use :3001; only :3000 → `127.0.0.1:55432/exir_test` | netstat evidence in report |
| R3-0004 | Soft-deleted / missing product URLs | Soft-delete storefront returns **404** (not 410); unknown slug returns **200** with not-found body | UNRESOLVED (not fixed this pass) | curl evidence in report §E |

## Decisions recorded

1. Production Nest/Next *builds* run with `backend/.env.test` (`NODE_ENV=development`, `PAYMENT_PROVIDER=mock`) so loopback CORS + mock gateway work locally without reading `backend/.env`.
2. Storefront served at `http://127.0.0.1:3011` (Next start); admin SPA at `http://127.0.0.1:4201` (`serve` of production build). Port 4200 was occupied by an unrelated ZeroTech Angular app.
3. Paymob: mock provider + `qa/paymob-stub.mjs` HMAC helper only. No live Paymob keys used.
4. Git: three separate repos under the project folder; commits for app fixes land in `backend` on `full-test`.
