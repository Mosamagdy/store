# FIN-0004 — SSE / realtime memory leak fix

## Root cause

- SSE sessions only listened for `req.close`, so client aborts and `res` errors often skipped teardown; `DomainEventsService.onEvent` listeners, heartbeats, and coalesce timers accumulated.
- Catalogue coalesce buffer had no upper bound — slow clients could grow unbounded `DomainEvent[]` between flushes.
- Connection accounting lived in duplicate per-controller fields without guaranteed `perIp` map cleanup on all exit paths.
- Global HTTP throttler returned 429 on rapid SSE reconnect soak, masking the dedicated SSE caps.

## Fix

- Shared `SseConnectionRegistryService` for catalog/admin caps with `tryAcquire` / `release` and IP map deletion at zero.
- `bindSseLifecycle` + `sseWrite` on `req`/`res` close+error with idempotent teardown (clear timers, unsubscribe, flush buffer).
- Bound catalogue coalesce buffer (`MAX_COALESCE_BUFFER=256`); `heartbeat.unref()` on both streams.
- `DomainEventsService.onModuleDestroy` quits the single shared Redis pub/sub pair; `setMaxListeners(0)` for high fan-out.
- `@SkipThrottle()` on SSE + metrics routes (caps return 429 instead of throttler 429).
- `GET /api/v1/stream/metrics` exposes connection + listener counts for soak QA.

## Evidence (PASS)

Run: `node qa/fin-sse-scale.mjs` — full JSON at `qa/evidence/rt/sse-scale.json`.

| Check | Result |
| --- | --- |
| 500 connect/disconnect cycles | 500/500 OK, `eventListeners` 0 after, connections 0 |
| Server RSS delta (soak) | ~8.4 MB (165892096 → 174268416) |
| 200 concurrent catalog SSE | 200×200 OK, listeners 0 after |
| Per-IP cap (3 concurrent) | 4th connection → 429 JSON, no crash |

**Verdict: PASS**