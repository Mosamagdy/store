/**
 * One-command realtime gate against the local harness.
 * Expects: backend :3000, storefront :3011, admin :4201, infra up.
 * Usage: node qa/run-realtime.mjs
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');
const evidence = join(__dirname, 'evidence', 'rt');
mkdirSync(evidence, { recursive: true });

const API = process.env.E2E_API_URL || 'http://127.0.0.1:3000/api/v1';
const STORE = process.env.E2E_STOREFRONT_URL || process.env.STOREFRONT_URL || 'http://127.0.0.1:3011';

if (/:3001\b/.test(API) || /:3001\b/.test(STORE)) {
  console.error('REFUSING :3001');
  process.exit(2);
}

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, {
    cwd: opts.cwd || root,
    env: { ...process.env, ...opts.env },
    encoding: 'utf8',
    shell: process.platform === 'win32',
    timeout: opts.timeout || 600_000,
  });
  if (r.stdout) process.stdout.write(r.stdout);
  if (r.stderr) process.stderr.write(r.stderr);
  return r.status ?? 1;
}

async function loginAdmin() {
  const body = await fetch(`${API}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-requested-with': 'XMLHttpRequest' },
    body: JSON.stringify({
      email: 'admin@exir.test',
      password: 'R3-Admin-Passw0rd-NotPlaceholder!',
    }),
  }).then((r) => r.json());
  return body.data?.accessToken || body.data?.tokens?.accessToken;
}

async function latencySuite(runs = 10) {
  const require = createRequire(join(root, 'storefront', 'package.json'));
  const { chromium } = require('playwright');
  const token = await loginAdmin();
  const cats = await fetch(`${API}/admin/categories`, {
    headers: { Authorization: `Bearer ${token}` },
  }).then((r) => r.json());
  const categoryId = (cats.data || [])[0]?.id;
  if (!token || !categoryId) throw new Error('admin/category missing');

  const browser = await chromium.launch({ headless: true });
  const samples = [];

  for (let i = 0; i < runs; i++) {
    const storeCtx = await browser.newContext();
    const storePage = await storeCtx.newPage();
    await storePage.goto(`${STORE}/products`, { waitUntil: 'domcontentloaded', timeout: 60_000 });

    const slug = `rt-lat-${Date.now()}-${i}`;
    const nameEn = `RT Latency ${i} ${randomUUID().slice(0, 6)}`;
    const createRes = await fetch(`${API}/admin/products`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'content-type': 'application/json',
        'x-requested-with': 'XMLHttpRequest',
      },
      body: JSON.stringify({
        sku: `RTL${Date.now()}${i}`.slice(0, 20),
        slug,
        nameEn,
        nameAr: 'قياس',
        categoryId,
        basePriceCents: 4400,
        availableStock: 4,
        status: 'LIVE',
      }),
    });
    const t0 = Date.now();
    if (!createRes.ok) {
      samples.push({ i, ok: false, domMs: null, apiMs: null, createStatus: createRes.status });
      await storeCtx.close();
      continue;
    }

    let domMs = null;
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      const hit = await storePage.evaluate((n) => document.body?.innerText?.includes(n) || false, nameEn);
      if (hit) {
        domMs = Date.now() - t0;
        break;
      }
      await storePage.waitForTimeout(100);
    }

    let apiMs = null;
    const apiStart = Date.now();
    while (Date.now() - apiStart < 3000) {
      const res = await fetch(`${API}/products?q=${encodeURIComponent(nameEn)}&limit=5`);
      const data = await res.json();
      const list = data.data || [];
      if (list.some((p) => p.slug === slug || p.nameEn === nameEn || p.name === nameEn)) {
        apiMs = Date.now() - apiStart;
        break;
      }
      await new Promise((r) => setTimeout(r, 80));
    }

    samples.push({
      i,
      ok: domMs != null && domMs <= 2000 && apiMs != null && apiMs <= 2000,
      domMs,
      apiMs,
      createStatus: createRes.status,
    });
    await storeCtx.close();
  }

  await browser.close();

  const doms = samples.map((s) => s.domMs).filter((n) => n != null).sort((a, b) => a - b);
  const apis = samples.map((s) => s.apiMs).filter((n) => n != null).sort((a, b) => a - b);
  const pct = (arr, p) => (arr.length ? arr[Math.min(arr.length - 1, Math.ceil((p / 100) * arr.length) - 1)] : null);

  const summary = {
    at: new Date().toISOString(),
    runs,
    samples,
    dom: { p50: pct(doms, 50), p95: pct(doms, 95), n: doms.length },
    api: { p50: pct(apis, 50), p95: pct(apis, 95), n: apis.length },
    pass: samples.every((s) => s.ok) && (pct(doms, 95) ?? 9999) <= 2000,
  };
  writeFileSync(join(evidence, 'latency-create.json'), JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(summary, null, 2));
  return summary.pass ? 0 : 1;
}

async function sseAuthAndFanout() {
  const results = {};
  const fake = await fetch(`${API}/admin/stream`, {
    headers: { Authorization: 'Bearer totally-fake' },
  });
  results.fakeBearer = fake.status;
  try {
    fake.body?.cancel?.();
  } catch {
    /* ignore */
  }

  // Direct catalog SSE receives product.updated after create
  const token = await loginAdmin();
  const cats = await fetch(`${API}/admin/categories`, {
    headers: { Authorization: `Bearer ${token}` },
  }).then((r) => r.json());
  const categoryId = (cats.data || [])[0]?.id;

  const ac = new AbortController();
  const ssePromise = (async () => {
    const res = await fetch(`${API}/stream/catalog`, { signal: ac.signal });
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    const t0 = Date.now();
    while (Date.now() - t0 < 8000) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      if (buf.includes('event: product.updated')) {
        return { ok: true, ms: Date.now() - t0, snippet: buf.slice(0, 500) };
      }
    }
    return { ok: false, ms: Date.now() - t0, snippet: buf.slice(0, 500) };
  })();

  await new Promise((r) => setTimeout(r, 400));
  await fetch(`${API}/admin/products`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      'x-requested-with': 'XMLHttpRequest',
    },
    body: JSON.stringify({
      sku: `RTSSE${Date.now()}`.slice(0, 20),
      slug: `rt-sse-${Date.now()}`,
      nameEn: `RT SSE ${randomUUID().slice(0, 6)}`,
      nameAr: 'س',
      categoryId,
      basePriceCents: 1100,
      availableStock: 2,
      status: 'LIVE',
    }),
  });

  const fan = await ssePromise;
  ac.abort();
  results.catalogFanout = fan;
  results.pass = results.fakeBearer === 401 && fan.ok;
  writeFileSync(join(evidence, 'sse-api.json'), JSON.stringify(results, null, 2));
  console.log(JSON.stringify(results, null, 2));
  return results.pass ? 0 : 1;
}

async function main() {
  console.log('=== unit: storefront SSE contract ===');
  let code = run(process.execPath, ['src/providers/realtime-sse-contract.test.mjs'], {
    cwd: join(root, 'storefront'),
  });

  console.log('=== unit: backend catalog SSE contract ===');
  code |= run('npx', ['jest', 'src/modules/realtime/catalog-sse-contract.spec.ts', '--runInBand'], {
    cwd: join(root, 'backend'),
  });

  console.log('=== API SSE fan-out + auth ===');
  code |= await sseAuthAndFanout();

  console.log('=== Playwright realtime.spec.ts ===');
  code |= run('npx', ['playwright', 'test', 'e2e/realtime.spec.ts', '--project=chromium'], {
    cwd: join(root, 'storefront'),
    env: {
      E2E_API_URL: API,
      E2E_STOREFRONT_URL: STORE,
      STOREFRONT_URL: STORE,
      PLAYWRIGHT_BASE_URL: STORE,
      CI: '1', // disable webServer; use already-running production storefront
    },
  });

  console.log('=== latency create×10 ===');
  code |= await latencySuite(10);

  process.exit(code === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
