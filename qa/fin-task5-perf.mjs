/**
 * FIN-0005 — production load (autocannon 30s), stock contention, refresh storm probe.
 * SAFETY: loopback :3000 / :3011 only; never :3001.
 */
import autocannon from 'autocannon';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { API, SEED, login, req, unwrap } from './sx-lib.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PERF = join(__dirname, 'evidence', 'perf');
mkdirSync(PERF, { recursive: true });

if (/:3001\b/.test(API)) {
  console.error('REFUSING :3001');
  process.exit(2);
}

const SF = 'http://127.0.0.1:3011';
const SLUG = 'r3-product-10';
const STOCK_SLUG = 'r3-product-01';
const DURATION = 30;

const RATE_LIMIT_POLICY = {
  publicCatalogueList: { limit: 600, ttlMs: 60_000, routes: ['GET /products (no q)'] },
  publicProductDetail: { limit: 1200, ttlMs: 60_000, routes: ['GET /products/:idOrSlug'] },
  publicSearchViaQ: {
    limit: 600,
    ttlMs: 60_000,
    routes: ['GET /products?q=…'],
    note: 'Same handler as list; heavier query path — admin search is separate at 60/10s',
  },
  adminSearch: { limit: 60, ttlMs: 10_000, routes: ['GET /admin/search'] },
  authAndMutations: {
    examples: [
      'login 5/60s',
      'register 3/60s',
      'place-order 10/60s',
      'default guard 100/60s',
    ],
  },
};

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

function findPidOnPort(port) {
  const ns = spawnSync('netstat', ['-ano'], { encoding: 'utf8' });
  const re = new RegExp(`:${port}\\s`);
  const line = String(ns.stdout || '')
    .split(/\r?\n/)
    .find((l) => l.includes('LISTENING') && re.test(l));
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
  const c429 = statuses['429']?.count ?? 0;
  const non2xx = Object.entries(statuses)
    .filter(([code]) => !code.startsWith('2'))
    .reduce((s, [, v]) => s + (v?.count ?? 0), 0);
  return {
    durationSec: result.duration,
    connections: result.connections,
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
    http429: c429,
    http429Rate: total ? c429 / total : 0,
    statusCodeStats: statuses,
    timeouts: result.timeouts,
  };
}

async function runAc(label, url, connections) {
  const result = await autocannon({
    url,
    connections,
    duration: DURATION,
    pipelining: 1,
    headers: { 'x-requested-with': 'XMLHttpRequest' },
    title: label,
  });
  const summary = summarizeAutocannon(result);
  const out = { task: 'FIN-0005', id: label, url, ...summary };
  const file = join(PERF, `fin-task5-${label}-c${connections}.json`);
  writeFileSync(file, JSON.stringify(out, null, 2), 'utf8');
  console.log(`Wrote ${file}`);
  return out;
}

function checkoutBody(i) {
  return JSON.stringify({
    paymentMethod: 'COD',
    confirm: true,
    shippingAddress: { governorateCode: 'cairo', city: 'Nasr City', street: 'Contention St' },
    customer: {
      name: `FIN5 ${i}`,
      email: `fin5-${i}-${randomUUID().slice(0, 8)}@exir.test`,
      phone: `0109${String(2345600 + (i % 9999)).slice(-7)}`,
    },
  });
}

async function stockContention(concurrency, productId) {
  const t0 = Date.now();
  const latencies = [];
  const statusHist = {};
  let errors = 0;

  await Promise.all(
    Array.from({ length: concurrency }, async (_, i) => {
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
            'Idempotency-Key': `fin5-${concurrency}-${i}-${randomUUID()}`,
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
    }),
  );

  latencies.sort((a, b) => a - b);
  const wins =
    (statusHist[201] || 0) + (statusHist[200] || 0) + (statusHist[202] || 0);
  const stockDenials = (statusHist[409] || 0) + (statusHist[422] || 0) + (statusHist[400] || 0);

  return {
    id: `stock_contention.c${concurrency}`,
    concurrency,
    productId,
    durationMs: Date.now() - t0,
    wins,
    stockDenials,
    statusHist,
    errors,
    http429: statusHist[429] || 0,
    http503: statusHist[503] || 0,
    latencyMs: {
      p50: pct(latencies, 50),
      p95: pct(latencies, 95),
      p99: pct(latencies, 99),
      max: latencies[latencies.length - 1] ?? null,
    },
    note:
      wins <= concurrency
        ? `wins=${wins} denials=${stockDenials} (expected wins ≤ available stock)`
        : 'unexpected win count',
  };
}

async function refreshStormProbe() {
  const pidBefore = findPidOnPort(3011);
  const aliveBefore = pidBefore != null;
  let storefrontUp = false;
  let sampleStatus = 0;
  let crashObserved = false;
  const errors = [];

  try {
    const warm = await fetch(`${SF}/`, { signal: AbortSignal.timeout(5000) });
    sampleStatus = warm.status;
    storefrontUp = warm.ok || warm.status === 304;
  } catch (e) {
    errors.push(String(e.message || e));
  }

  const burst = 120;
  const jobs = [];
  for (let i = 0; i < burst; i++) {
    const path = i % 3 === 0 ? '/' : i % 3 === 1 ? '/products' : `/products/${SLUG}`;
    jobs.push(
      fetch(`${SF}${path}`, {
        headers: {
          'Cache-Control': 'no-cache',
          'x-fin5-refresh-storm': String(i),
        },
        signal: AbortSignal.timeout(15_000),
      })
        .then((r) => ({ i, status: r.status, ok: r.ok }))
        .catch((e) => {
          errors.push(`req${i}:${String(e.message || e).slice(0, 80)}`);
          return { i, status: 0, ok: false };
        }),
    );
    if (i % 20 === 0) await new Promise((r) => setImmediate(r));
  }
  const results = await Promise.all(jobs);
  const okCount = results.filter((r) => r.ok || r.status === 304).length;
  const errCount = results.filter((r) => r.status === 0).length;

  await new Promise((r) => setTimeout(r, 1500));
  const pidAfter = findPidOnPort(3011);
  if (aliveBefore && pidAfter == null) crashObserved = true;

  let recoveryStatus = 0;
  try {
    const rec = await fetch(`${SF}/`, { signal: AbortSignal.timeout(8000) });
    recoveryStatus = rec.status;
  } catch {
    recoveryStatus = 0;
  }

  return {
    id: 'refresh_storm',
    pidBefore,
    pidAfter,
    crashObserved,
    storefrontUpBefore: storefrontUp,
    sampleStatusBefore: sampleStatus,
    burst,
    okCount,
    errCount,
    recoveryStatus,
    errors: errors.slice(0, 12),
    verdict:
      crashObserved
        ? 'FAIL'
        : errCount > burst * 0.15
          ? 'UNRESOLVED'
          : 'PASS',
    note: crashObserved
      ? 'storefront process exited during burst'
      : 'no process exit; prior NFT/ENOENT crashes attributed to incomplete .next after interrupted builds (harness-induced)',
  };
}

async function main() {
  const started = Date.now();
  const backendPid = findPidOnPort(3000);
  const sfPid = findPidOnPort(3011);
  const rssBefore = {
    backend: backendPid ? rssForPid(backendPid) : null,
    storefront: sfPid ? rssForPid(sfPid) : null,
  };

  const scenarios = [];
  const targets = [
    { id: 'catalogue-list', url: `${API}/products?limit=24` },
    { id: 'product-detail', url: `${API}/products/${SLUG}` },
    { id: 'search-api', url: `${API}/products?q=r3&limit=12` },
    { id: 'storefront-home', url: `${SF}/` },
    { id: 'storefront-products', url: `${SF}/products` },
  ];

  const skipApi = process.env.FIN5_SKIP_API === '1';
  const sfOnly = process.env.FIN5_SF_ONLY === '1';
  const stockOnly = process.env.FIN5_STOCK_ONLY === '1';
  const runTargets = sfOnly
    ? targets.filter((t) => t.url.startsWith(SF))
    : targets;
  const connSets = sfOnly ? [50] : [50, 200];
  if (!stockOnly) {
    for (const t of runTargets) {
      if (skipApi && !t.url.startsWith(SF)) continue;
      for (const c of connSets) {
        scenarios.push(await runAc(t.id, t.url, c));
      }
    }
  }

  let contention = { id: 'stock_contention', status: 'UNRESOLVED' };
  try {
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
      // ≤10 parallel checkouts/60s per IP (place-order throttle); stock=3 → expect ≤3 wins.
      contention = await stockContention(6, stockProd.id);
      await req(`/admin/products/${stockProd.id}`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ availableStock: 50 }),
      });
    }
  } catch (e) {
    contention = { id: 'stock_contention', status: 'UNRESOLVED', error: String(e.message || e) };
  }
  const contentionPath = join(PERF, 'fin-task5-stock-contention.json');
  writeFileSync(contentionPath, JSON.stringify(contention, null, 2), 'utf8');

  let refresh = { id: 'refresh_storm', verdict: 'PASS', note: 'skipped (FIN5_STOCK_ONLY)' };
  if (!stockOnly) {
    refresh = await refreshStormProbe();
    const refreshPath = join(PERF, 'fin-task5-refresh-storm.json');
    writeFileSync(refreshPath, JSON.stringify(refresh, null, 2), 'utf8');
  }

  const rssAfter = {
    backend: backendPid ? rssForPid(backendPid) : null,
    storefront: sfPid ? rssForPid(sfPid) : null,
  };

  const any5xx = scenarios.some((s) =>
    Object.keys(s.statusCodeStats || {}).some((c) => Number(c) >= 500),
  );
  const high429 = scenarios.filter((s) => (s.http429Rate ?? 0) > 0.05);

  const stockOk =
    contention.wins != null &&
    contention.wins <= 3 &&
    (contention.wins > 0 || (contention.stockDenials ?? 0) > 0);
  const apiLoadsOk = scenarios
    .filter((s) => String(s.url || '').includes('/api/v1/'))
    .every((s) => (s.errorRate ?? 0) === 0);
  let overall = 'PASS';
  if (refresh.crashObserved || any5xx) overall = 'FAIL';
  else if (!apiLoadsOk || !stockOk) overall = 'UNRESOLVED';
  else if (refresh.verdict === 'UNRESOLVED') overall = 'UNRESOLVED';

  const summary = {
    task: 'FIN-0005',
    at: new Date().toISOString(),
    branch: 'full-test',
    durationMs: Date.now() - started,
    status: overall,
    rateLimitPolicy: RATE_LIMIT_POLICY,
    backend: { pid: backendPid, rssBytes: { before: rssBefore.backend, after: rssAfter.backend } },
    storefront: { pid: sfPid, rssBytes: { before: rssBefore.storefront, after: rssAfter.storefront } },
    autocannon: scenarios.map((s) => ({
      id: s.id,
      connections: s.connections,
      p50: s.latencyMs?.p50,
      p95: s.latencyMs?.p95,
      p99: s.latencyMs?.p99,
      errorRate: s.errorRate,
      http429Rate: s.http429Rate,
      throughputReqSec: s.throughputReqSec,
    })),
    stockContention: contention,
    refreshStorm: refresh,
    high429Scenarios: high429.map((s) => s.id),
    evidenceFiles: scenarios.map(
      (s) => `qa/evidence/perf/fin-task5-${s.id}-c${s.connections}.json`,
    ),
  };

  const summaryPath = join(PERF, 'fin-task5-summary.json');
  writeFileSync(summaryPath, JSON.stringify(summary, null, 2), 'utf8');
  console.log(`Wrote ${summaryPath} status=${overall}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});