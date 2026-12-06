import { createRequire } from 'node:module';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');
const require = createRequire(join(root, 'storefront', 'package.json'));
const { chromium } = require('playwright');

const API = 'http://127.0.0.1:3000/api/v1';
const STORE = 'http://127.0.0.1:3011';

const login = await fetch(`${API}/auth/login`, {
  method: 'POST',
  headers: {
    'content-type': 'application/json',
    'x-requested-with': 'XMLHttpRequest',
  },
  body: JSON.stringify({
    email: 'admin@exir.test',
    password: 'R3-Admin-Passw0rd-NotPlaceholder!',
  }),
}).then((r) => r.json());
const token = login.data?.accessToken || login.data?.tokens?.accessToken;
const cats = await fetch(`${API}/admin/categories`, {
  headers: { Authorization: `Bearer ${token}` },
}).then((r) => r.json());
const categoryId = cats.data[0].id;

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();
page.on('console', (m) => console.log('console', m.type(), m.text()));
page.on('pageerror', (e) => console.log('pageerror', e.message));

const res = await page.goto(`${STORE}/products?sortBy=newest`, {
  waitUntil: 'domcontentloaded',
  timeout: 60_000,
});
console.log('gotoStatus', res?.status());
console.log('title', await page.title());
console.log('bodyHead', await page.evaluate(() => document.body?.innerText?.slice(0, 240)));

const sseState = await page.evaluate(async () => {
  return await new Promise((resolve) => {
    const es = new EventSource('http://127.0.0.1:3000/api/v1/stream/catalog');
    const t = setTimeout(() => {
      es.close();
      resolve({ readyState: es.readyState, err: 'timeout' });
    }, 4000);
    es.onopen = () => {
      clearTimeout(t);
      const s = es.readyState;
      es.close();
      resolve({ readyState: s, open: true });
    };
    es.onerror = () => {
      clearTimeout(t);
      resolve({ readyState: es.readyState, err: 'error' });
    };
  });
});
console.log('sseProbe', sseState);

const slug = `rt-dbg-${Date.now()}`;
const nameEn = `RT DBG ${randomUUID().slice(0, 6)}`;
const created = await fetch(`${API}/admin/products`, {
  method: 'POST',
  headers: {
    Authorization: `Bearer ${token}`,
    'content-type': 'application/json',
    'x-requested-with': 'XMLHttpRequest',
  },
  body: JSON.stringify({
    sku: `RTD${Date.now()}`.slice(0, 20),
    slug,
    nameEn,
    nameAr: `تجربة ${Date.now()}`,
    categoryId,
    basePriceCents: 3300,
    availableStock: 3,
    status: 'LIVE',
  }),
});
const cjson = await created.json();
console.log('create', created.status, cjson.data?.id, slug);

const t0 = Date.now();
let hit = null;
while (Date.now() - t0 < 8000) {
  const ok = await page.evaluate((s) => {
    return (
      !!document.querySelector(`a[href*="/products/${s}"]`) ||
      (document.body?.innerText || '').includes(s)
    );
  }, slug);
  if (ok) {
    hit = Date.now() - t0;
    break;
  }
  await page.waitForTimeout(150);
}
console.log('domHitMs', hit);

const api = await fetch(
  `${API}/products?q=${encodeURIComponent(nameEn)}&limit=5`,
).then((r) => r.json());
console.log(
  'apiHits',
  (api.data || []).map((p) => p.slug),
);

await page.screenshot({ path: join(__dirname, 'evidence', 'rt-debug-dom.png') });
await browser.close();
process.exit(hit != null ? 0 : 1);
