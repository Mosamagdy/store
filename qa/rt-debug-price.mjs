import { createRequire } from 'node:module';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { chromium } = createRequire(join(root, 'storefront', 'package.json'))('playwright');

const API = process.env.E2E_API_URL || 'http://127.0.0.1:3000/api/v1';
const STORE = process.env.E2E_STOREFRONT_URL || 'http://127.0.0.1:3011';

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
const nameEn = `RTPD ${stamp}`;
const nameAr = `منتج قياس ${stamp}`;
const slug = `rt-pd-${stamp}`;
const created = await fetch(`${API}/admin/products`, {
  method: 'POST',
  headers: {
    Authorization: `Bearer ${token}`,
    'content-type': 'application/json',
    'x-requested-with': 'XMLHttpRequest',
  },
  body: JSON.stringify({
    sku: `PD${stamp}`.slice(0, 20),
    slug,
    nameEn,
    nameAr,
    categoryId,
    basePriceCents: 5000,
    availableStock: 5,
    status: 'LIVE',
  }),
}).then(async (r) => ({ status: r.status, body: await r.json() }));
const id = created.body.data.id;
console.log({ created: created.status, id, slug });

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();
await page.goto(`${STORE}/products?sortBy=newest`, {
  waitUntil: 'domcontentloaded',
  timeout: 60_000,
});
await page.waitForTimeout(3500);
await page
  .waitForFunction(
    (s) => !!document.querySelector(`a[href*="/products/${s}"]`),
    slug,
    { timeout: 8000 },
  )
  .catch(() => null);

const before = await page.evaluate((s) => {
  const a = document.querySelector(`a[href*="/products/${s}"]`);
  const rootEl = a?.closest('[class*="rounded"]') || a?.parentElement?.parentElement;
  return {
    href: !!a,
    text: rootEl?.innerText?.slice(0, 400) || null,
    nameEnInPage: document.body.innerText.includes(`RTPD`),
  };
}, slug);
console.log('before', before);

const patch = await fetch(`${API}/admin/products/${id}`, {
  method: 'PATCH',
  headers: {
    Authorization: `Bearer ${token}`,
    'content-type': 'application/json',
    'x-requested-with': 'XMLHttpRequest',
  },
  body: JSON.stringify({ basePriceCents: 12300 }),
});
console.log('patch', patch.status);
await page.waitForTimeout(4000);

const after = await page.evaluate((s) => {
  const a = document.querySelector(`a[href*="/products/${s}"]`);
  const rootEl = a?.closest('[class*="rounded"]') || a?.parentElement?.parentElement;
  return {
    href: !!a,
    text: rootEl?.innerText?.slice(0, 400) || null,
  };
}, slug);
console.log('after', after);
await browser.close();
