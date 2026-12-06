/**
 * SX Task 8 — HTTP load (autocannon + checkout contention + SSE fan-out).
 * SAFETY: loopback :3000 only; never :3001.
 */
import autocannon from 'autocannon';
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import {
  API,
  API_ROOT,
  SEED,
  EVIDENCE_DIR,
  appendSxLog,
  login,
  req,
  unwrap,
} from './sx-lib.mjs';

if (API.includes(':3001')) {
  console.error('REFUSING :3001');
  process.exit(2);
}

const started = Date.now();
const SLUG = 'r3-product-10';
const STOCK_SLUG = 'r3-product-01';

function rssForPid(pid) {
  try {
    const ps = spawnSync(
      'powershell',
      [
        '-NoProfile',
        '-Command',
        `(Get-Process -Id ${pid} -ErrorAction SilentlyContinue).WorkingSet64`,
      ],
      { encoding: 'utf8' },
    );
    const n = Number(String(ps.stdout || '').trim());
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

function findBackendPid() {
  const ns = spawnSync('netstat', ['-ano'], { encoding: 'utf8' });
  const line = String(ns.stdout || '')
    .split(/\r?\n/)
    .find((l) => l.includes('LISTENING') && l.includes(':3000') && l.includes('0.0.0.0:3000'));
  if (!line) return null;
  const parts = line.trim().split(/\s+/);
  return Number(parts[parts.length - 1]) || null;
}

function pct(latency, p) {
  const idx = Math.min(latency.length - 1, Math.max(0, Math.ceil((p / 100) * latency.length) - 1));
  return latency[idx] ?? null;
}

function summarizeAutocannon(result) {
  const lat = result.latency ?? {};
  const statuses = result.statusCodeStats ?? {};
  const total = result.requests?.total ?? 0;
  const errors = result.errors ?? 0;
  const non2xx = Object.entries(statuses)
    .filter(([code]) => !code.startsWith('2'))
    .reduce((s, [, v]) => s + (v?.count ?? 0), 0);
  return {
    durationSec: result.duration,
    connections: result.connections,
    pipelining: result.pipelining,
    requestsTotal: total,
    throughputReqSec: result.requests?.average,
    latencyMs: {
      p50: lat.p50 ?? lat.mean,
      p95: lat.p97_5 ?? lat.p99,
      p99: lat.p99,
      max: lat.max,
      mean: lat.mean,
    },
    errors,
    errorRate: total ? errors / total : 0,
    non2xx,
    non2xxRate: total ? non2xx / total : 0,
    statusCodeStats: statuses,
    timeouts: result.timeouts,
    mismatches: result.mismatches,
  };
}

async function runAutocannon(label, url, opts = {}) {
  const result = await autocannon({
    url,
    connections: opts.connections ?? 10,
    duration: opts.duration ?? 10,
    pipelining: opts.pipelining ?? 1,
    headers: {
      'x-requested-with': 'XMLHttpRequest',
      ...(opts.headers || {}),
    },
    method: opts.method ?? 'GET',
    body: opts.body,
    title: label,
  });
  return { id: label, ...summarizeAutocannon(result) };
}

function checkoutBody(i) {
  return JSON.stringify({
    paymentMethod: 'COD',
    confirm: true,
    shippingAddress: { governorateCode: 'cairo', city: 'Nasr City', street: 'Load St' },
    customer: {
      name: `Load ${i}`,
      email: `load-${i}-${randomUUID().slice(0, 8)}@exir.test`,
      phone: `0109${String(100000 + (i % 900000)).slice(-7)}`,
    },
  });
}

async function checkoutContention(concurrency, productId) {
  const t0 = Date.now();
  const latencies = [];
  const statusHist = {};
  let errors = 0;

  const jobs = Array.from({ length: concurrency }, async (_, i) => {
    const ct = randomUUID();
    const tItem = Date.now();
    try {
      await req('/cart/items', {
        method: 'POST',
        headers: { 'x-cart-token': ct },
        body: JSON.stringify({ productId, quantity: 1 }),
        noRetry: true,
        timeoutMs: 30_000,
      });
      const place = await req('/checkout', {
        method: 'POST',
        headers: {
          'x-cart-token': ct,
          'Idempotency-Key': `sx-load-${concurrency}-${i}-${randomUUID()}`,
        },
        body: checkoutBody(i),
        noRetry: true,
        timeoutMs: 45_000,
      });
      latencies.push(Date.now() - tItem);
      const code = place.status || 0;
      statusHist[code] = (statusHist[code] || 0) + 1;
      if (code === 0) errors += 1;
    } catch {
      errors += 1;
      statusHist[0] = (statusHist[0] || 0) + 1;
    }
  });
  await Promise.all(jobs);
  latencies.sort((a, b) => a - b);
  const total = concurrency;
  const s429 = statusHist[429] || 0;
  const s503 = statusHist[503] || 0;
  const s5xx = Object.entries(statusHist)
    .filter(([c]) => Number(c) >= 500)
    .reduce((s, [, n]) => s + n, 0);
  const wins = (statusHist[201] || 0) + (statusHist[200] || 0);
  return {
    id: `checkout.stock_contention.c${concurrency}`,
    concurrency,
    durationMs: Date.now() - t0,
    requestsTotal: total,
    wins,
    statusHist,
    errors,
    errorRate: total ? errors / total : 0,
    http429: s429,
    http503: s503,
    http5xx: s5xx,
    latencyMs: {
      p50: pct(latencies, 50),
      p95: pct(latencies, 95),
      p99: pct(latencies, 99),
      max: latencies[latencies.length - 1] ?? null,
      mean: latencies.length
        ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length)
        : null,
    },
    note:
      s5xx > 0
        ? '5xx observed — possible crashes'
        : s429 + s503 > 0
          ? 'throttle/busy responses (429/503) without 5xx'
          : 'no 429/503/5xx in histogram',
  };
}

async function sseFanout(targetClients) {
  const url = `${API}/stream/catalog`;
  const opened = [];
  const t0 = Date.now();
  let openOk = 0;
  let openFail = 0;

  for (let i = 0; i < targetClients; i++) {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 12_000);
    const p = fetch(url, {
      headers: { Accept: 'text/event-stream', 'x-requested-with': 'XMLHttpRequest' },
      signal: ac.signal,
    })
      .then(async (res) => {
        if (res.status === 200 && res.body) {
          openOk += 1;
          const reader = res.body.getReader();
          await reader.read();
          try {
            await reader.cancel();
          } catch {
            /* ignore */
          }
        } else {
          openFail += 1;
        }
      })
      .catch(() => {
        openFail += 1;
      })
      .finally(() => clearTimeout(timer));
    opened.push(p);
    if (i > 0 && i % 40 === 0) await new Promise((r) => setImmediate(r));
  }

  await Promise.allSettled(opened);
  const sustained = openOk >= targetClients * 0.85;
  return {
    id: `sse.stream.catalog.clients${targetClients}`,
    targetClients,
    openOk,
    openFail,
    durationMs: Date.now() - t0,
    status: sustained ? 'PASS' : openOk >= targetClients * 0.5 ? 'PARTIAL' : 'FAIL',
    note: sustained
      ? 'majority connections reached 200 + first chunk'
      : 'Windows/host may not sustain full fan-out — see openOk',
  };
}

async function main() {
  const pid = findBackendPid();
  const rssBefore = pid ? rssForPid(pid) : null;

  const scenarios = [];

  scenarios.push(
    await runAutocannon('catalogue.list', `${API}/products?limit=24`, {
      connections: 50,
      duration: 12,
    }),
  );
  scenarios.push(
    await runAutocannon('product.by_slug', `${API}/products/${SLUG}`, {
      connections: 50,
      duration: 12,
    }),
  );
  scenarios.push(
    await runAutocannon('search', `${API}/products?q=r3&limit=12`, {
      connections: 50,
      duration: 12,
    }),
  );

  const admin = await login(SEED.admin.email, SEED.admin.password);
  const adminToken =
    unwrap(admin.body)?.tokens?.accessToken || unwrap(admin.body)?.accessToken || '';
  const products = await req('/products?limit=50');
  const items = Array.isArray(unwrap(products.body))
    ? unwrap(products.body)
    : unwrap(products.body)?.items || [];
  const stockProd = items.find((x) => x.slug === STOCK_SLUG) || items[0];

  if (adminToken && stockProd?.id) {
    await req(`/admin/products/${stockProd.id}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ availableStock: 3 }),
    });
    scenarios.push(await checkoutContention(50, stockProd.id));
    await req(`/admin/products/${stockProd.id}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ availableStock: 5 }),
    });
    scenarios.push(await checkoutContention(200, stockProd.id));
  } else {
    scenarios.push({
      id: 'checkout.stock_contention',
      status: 'UNRESOLVED',
      detail: 'missing admin token or product',
    });
  }

  const sse200 = await sseFanout(200);
  scenarios.push(sse200);
  let sse500 = { id: 'sse.stream.catalog.clients500', status: 'UNRESOLVED', note: 'skipped after 200 fan-out FAIL' };
  if (sse200.openOk >= 150) {
    sse500 = await sseFanout(500);
    scenarios.push(sse500);
  } else {
    scenarios.push({
      ...sse500,
      note: 'skipped 500 clients — 200 fan-out below 150 openOk (UNRESOLVED Windows sustain)',
    });
  }

  const rssAfter = pid ? rssForPid(pid) : null;

  const out = {
    task: 'SX-8-load',
    at: new Date().toISOString(),
    durationMs: Date.now() - started,
    target: API_ROOT,
    storefront3011: { probed: false, httpCode: null, note: 'storefront not required; API load primary' },
    backend: {
      pid,
      rssBytes: { before: rssBefore, after: rssAfter, delta: rssBefore && rssAfter ? rssAfter - rssBefore : null },
    },
    autocannonVersion: 'qa/node_modules',
    scenarios,
    summary: {
      scenarioCount: scenarios.length,
      any5xx: scenarios.some((s) => (s.http5xx ?? 0) > 0 || Object.keys(s.statusCodeStats || {}).some((c) => c >= '500' && c < '600')),
      checkout429_503: scenarios
        .filter((s) => String(s.id || '').includes('checkout'))
        .map((s) => ({ id: s.id, http429: s.http429, http503: s.http503 })),
    },
  };

  try {
    const sf = await fetch('http://127.0.0.1:3011/', { signal: AbortSignal.timeout(3000) });
    out.storefront3011 = { probed: true, httpCode: sf.status, note: 'optional catalogue via BFF' };
  } catch {
    out.storefront3011 = { probed: true, httpCode: 0, note: 'storefront :3011 down during run' };
  }

  const path = `${EVIDENCE_DIR}/load.json`;
  writeFileSync(path, JSON.stringify(out, null, 2), 'utf8');
  appendSxLog(`sx-load.mjs → load.json (${scenarios.length} scenarios)`);
  console.log(`Wrote ${path}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});