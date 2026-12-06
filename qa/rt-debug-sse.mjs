import { createRequire } from 'node:module';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { chromium } = createRequire(join(root, 'storefront', 'package.json'))('playwright');

const API = 'http://127.0.0.1:3000/api/v1';
const STORE = 'http://127.0.0.1:3011';

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();
page.on('console', (m) => console.log('console', m.type(), m.text()));
page.on('pageerror', (e) => console.log('pageerror', e.message));
page.on('requestfailed', (r) => console.log('reqfail', r.url(), r.failure()?.errorText));

await page.goto(`${STORE}/products?sortBy=newest`, { waitUntil: 'domcontentloaded', timeout: 60_000 });
await page.waitForTimeout(5000);
const info = await page.evaluate(() => ({
  api: process.env?.NEXT_PUBLIC_API_URL,
  hasES: typeof EventSource !== 'undefined',
  scripts: [...document.scripts].map((s) => s.src).filter(Boolean).slice(0, 8),
}));
// NEXT_PUBLIC is baked — read from a data attribute or inline
const baked = await page.evaluate(() => {
  const html = document.documentElement.innerHTML;
  const m = html.match(/127\.0\.0\.1:3000[^"']*/);
  const m2 = html.match(/NEXT_PUBLIC_API_URL[^"']{0,80}/);
  return { m: m?.[0], m2: m2?.[0], esProbe: !!window.EventSource };
});
console.log({ info, baked });

// open SSE from page context
const sse = await page.evaluate(async () => {
  return await new Promise((resolve) => {
    const url = 'http://127.0.0.1:3000/api/v1/stream/catalog';
    const es = new EventSource(url);
    const out = { open: false, events: [], error: null };
    const t = setTimeout(() => {
      es.close();
      resolve(out);
    }, 4000);
    es.onopen = () => {
      out.open = true;
    };
    es.onerror = () => {
      out.error = 'error';
    };
    es.addEventListener('catalog.version', (ev) => {
      out.events.push({ type: 'catalog.version', data: ev.data?.slice?.(0, 80) });
    });
    es.addEventListener('resync', (ev) => {
      out.events.push({ type: 'resync', data: ev.data?.slice?.(0, 80) });
    });
  });
});
console.log('sse', sse);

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
const categoryId = (cats.data || [])[0].id;
const stamp = Date.now();
const slug = `rt-sse-${stamp}`;
await fetch(`${API}/admin/products`, {
  method: 'POST',
  headers: {
    Authorization: `Bearer ${token}`,
    'content-type': 'application/json',
    'x-requested-with': 'XMLHttpRequest',
  },
  body: JSON.stringify({
    sku: `SS${stamp}`.slice(0, 20),
    slug,
    nameEn: `SSE ${stamp}`,
    nameAr: `بث ${stamp}`,
    categoryId,
    basePriceCents: 3300,
    availableStock: 3,
    status: 'LIVE',
  }),
});
await page.waitForTimeout(5000);
const found = await page.evaluate((s) => !!document.querySelector(`a[href*="/products/${s}"]`), slug);
console.log({ slug, found });
await browser.close();
