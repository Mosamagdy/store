/**
 * FIN Task 3 — 10-run create→DOM latency (p50/p95).
 */
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const evidence = join(root, 'qa', 'evidence', 'rt');
mkdirSync(evidence, { recursive: true });
const { chromium } = createRequire(join(root, 'storefront', 'package.json'))('playwright');

const API = process.env.E2E_API_URL || 'http://127.0.0.1:3000/api/v1';
const STORE = process.env.E2E_STOREFRONT_URL || 'http://127.0.0.1:3011';

function pct(sorted, p) {
  if (!sorted.length) return null;
  const i = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, i)];
}

const login = await fetch(`${API}/auth/login`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', 'x-requested-with': 'XMLHttpRequest' },
  body: JSON.stringify({
    email: 'admin@exir.test',
    password: 'R3-Admin-Passw0rd-NotPlaceholder!',
  }),
}).then((r) => r.json());
const token = login.data?.accessToken || login.data?.tokens?.accessToken;
const cats = await fetch(`${API}/admin/categories`, {
  headers: { Authorization: `Bearer ${token}` },
}).then((r) => r.json());
const categoryId = (cats.data || [])[0]?.id;
if (!token || !categoryId) throw new Error('admin bootstrap failed');

const browser = await chromium.launch({ headless: true });
const samples = [];
for (let i = 0; i < 10; i++) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(`${STORE}/products?sortBy=newest`, {
    waitUntil: 'domcontentloaded',
    timeout: 60_000,
  });
  await page.waitForTimeout(6000);
  const stamp = Date.now();
  const slug = `rt-lat-${stamp}-${i}`;
  const nameEn = `RT Latency ${i} ${randomUUID().slice(0, 6)}`;
  const createRes = await fetch(`${API}/admin/products`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      'x-requested-with': 'XMLHttpRequest',
    },
    body: JSON.stringify({
      sku: `RTL${stamp}${i}`.slice(0, 20),
      slug,
      nameEn,
      nameAr: `قياس ${i}`,
      categoryId,
      basePriceCents: 4400,
      availableStock: 4,
      status: 'LIVE',
    }),
  });
  const t0 = Date.now();
  let domMs = null;
  if (createRes.ok) {
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      const hit = await page.evaluate(
        (s) => !!document.querySelector(`a[href*="/products/${s}"]`),
        slug,
      );
      if (hit) {
        domMs = Date.now() - t0;
        break;
      }
      await page.waitForTimeout(50);
    }
  }
  let apiMs = null;
  const apiStart = Date.now();
  while (Date.now() - apiStart < 3000) {
    const res = await fetch(`${API}/products?q=${encodeURIComponent(nameEn)}&limit=5`);
    const data = await res.json();
    if ((data.data || []).some((p) => p.slug === slug)) {
      apiMs = Date.now() - apiStart;
      break;
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  samples.push({
    i,
    ok: domMs != null,
    domMs,
    apiMs,
    createStatus: createRes.status,
  });
  await ctx.close();
}
await browser.close();

const dom = samples.map((s) => s.domMs).filter((n) => n != null).sort((a, b) => a - b);
const api = samples.map((s) => s.apiMs).filter((n) => n != null).sort((a, b) => a - b);
const report = {
  at: new Date().toISOString(),
  samples,
  dom: { n: dom.length, p50: pct(dom, 50), p95: pct(dom, 95), max: dom[dom.length - 1] ?? null },
  api: { n: api.length, p50: pct(api, 50), p95: pct(api, 95), max: api[api.length - 1] ?? null },
  targetMs: 2000,
  pass: dom.length >= 8 && (pct(dom, 95) ?? 9999) <= 2000,
};
writeFileSync(join(evidence, 'latency-create.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report.dom), 'api', JSON.stringify(report.api), 'pass', report.pass);
process.exit(report.pass ? 0 : 1);
