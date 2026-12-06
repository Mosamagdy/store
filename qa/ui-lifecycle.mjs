/**
 * Playwright UI lifecycle: storefront browse/cart + admin login smoke.
 * Screenshots → qa/evidence/ui/
 */
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';

const __dirname = dirname(fileURLToPath(import.meta.url));
const requireFromStore = createRequire(join(__dirname, '..', 'storefront', 'package.json'));
const { chromium } = requireFromStore('playwright');

const evidence = join(__dirname, 'evidence', 'ui');
mkdirSync(evidence, { recursive: true });

const STORE = process.env.STOREFRONT_URL || 'http://127.0.0.1:3011';
const ADMIN = process.env.ADMIN_URL || 'http://127.0.0.1:4201';
const API = process.env.E2E_API_URL || 'http://127.0.0.1:3000/api/v1';

const results = [];
function record(id, status, detail, extra = {}) {
  results.push({ id, status, detail, ...extra });
  console.log(`${status.padEnd(10)} ${id}: ${detail}`);
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  const cspViolations = [];
  page.on('console', (msg) => {
    const t = msg.text();
    if (/content security policy|csp/i.test(t)) cspViolations.push(t);
  });

  {
    const t0 = Date.now();
    const res = await page.goto(STORE, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.screenshot({ path: join(evidence, '01-home.png'), fullPage: true });
    record('ui.home', res && res.ok() ? 'PASS' : 'FAIL', `status=${res?.status()} ms=${Date.now() - t0}`);
  }

  {
    try {
      await page.goto(`${STORE}/search?q=serum`, { waitUntil: 'domcontentloaded', timeout: 45000 });
      await page.screenshot({ path: join(evidence, '02-search-en.png') });
      record('ui.search_en', 'PASS', 'loaded');
    } catch (e) {
      record('ui.search_en', 'FAIL', String(e.message || e));
    }
    try {
      await page.goto(`${STORE}/search?q=${encodeURIComponent('منتج')}`, {
        waitUntil: 'domcontentloaded',
        timeout: 45000,
      });
      await page.screenshot({ path: join(evidence, '03-search-ar.png') });
      record('ui.search_ar', 'PASS', 'loaded');
    } catch (e) {
      record('ui.search_ar', 'FAIL', String(e.message || e));
    }
  }

  {
    try {
      const candidates = ['/products', '/shop', '/en/products', '/ar/products', '/'];
      let hit = null;
      for (const path of candidates) {
        const res = await page.goto(`${STORE}${path}`, { waitUntil: 'domcontentloaded', timeout: 45000 });
        if (res && res.status() < 500) {
          hit = { path, status: res.status() };
          break;
        }
      }
      await page.screenshot({ path: join(evidence, '04-catalogue.png'), fullPage: true });
      record('ui.catalogue', hit ? 'PASS' : 'FAIL', hit ? `${hit.path} ${hit.status}` : 'no page');
    } catch (e) {
      record('ui.catalogue', 'FAIL', String(e.message || e));
    }
  }

  {
    const products = await fetch(`${API}/products?limit=5`).then((r) => r.json());
    const list = products.data || [];
    const p = list.find((x) => x.slug?.startsWith('r3-product-1')) || list[0];
    const cartToken = randomUUID();
    await fetch(`${API}/cart/items`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-cart-token': cartToken,
        'x-requested-with': 'XMLHttpRequest',
      },
      body: JSON.stringify({ productId: p.id, quantity: 1 }),
    });
    await ctx.addCookies([
      { name: 'cart_token', value: cartToken, domain: '127.0.0.1', path: '/' },
    ]);
    await page.goto(`${STORE}/cart`, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.evaluate((t) => {
      try {
        localStorage.setItem('cartToken', t);
        localStorage.setItem('cart_token', t);
        localStorage.setItem('x-cart-token', t);
      } catch {
        /* ignore */
      }
    }, cartToken);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.screenshot({ path: join(evidence, '05-cart.png'), fullPage: true });
    const bodyText = await page.locator('body').innerText();
    record('ui.cart', /cart|سلة|checkout|total|EGP|ج/i.test(bodyText) ? 'PASS' : 'FAIL', `len=${bodyText.length}`);
  }

  {
    const res = await page.goto(`${STORE}/checkout`, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.screenshot({ path: join(evidence, '06-checkout.png'), fullPage: true });
    record('ui.checkout_page', res && res.status() < 500 ? 'PASS' : 'FAIL', `status=${res?.status()}`);
  }

  {
    const products = await fetch(`${API}/products?limit=1`).then((r) => r.json());
    const p = (products.data || [])[0];
    if (p?.slug) {
      const res = await page.goto(`${STORE}/products/${p.slug}`, {
        waitUntil: 'domcontentloaded',
        timeout: 45000,
      });
      await page.screenshot({ path: join(evidence, '07-product.png'), fullPage: true });
      record('ui.product', res && res.status() < 500 ? 'PASS' : 'FAIL', `status=${res?.status()} slug=${p.slug}`);
    } else {
      record('ui.product', 'FAIL', 'no product');
    }
  }

  {
    const login = await fetch(`${API}/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-requested-with': 'XMLHttpRequest' },
      body: JSON.stringify({
        email: 'admin@exir.test',
        password: 'R3-Admin-Passw0rd-NotPlaceholder!',
      }),
    }).then((r) => r.json());
    const token = login.data?.accessToken || login.data?.tokens?.accessToken;
    const products = await fetch(`${API}/products?limit=50`).then((r) => r.json());
    const draftLike = (products.data || []).find((x) => x.slug === 'r3-product-05');
    if (token && draftLike) {
      const catId = draftLike.categoryId || draftLike.category?.id;
      const created = await fetch(`${API}/admin/products`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${token}`,
          'x-requested-with': 'XMLHttpRequest',
        },
        body: JSON.stringify({
          sku: `R3DEL-${Date.now()}`.slice(0, 20),
          slug: `r3-del-${Date.now()}`,
          nameEn: 'Delete me',
          nameAr: 'احذفني',
          categoryId: catId,
          basePriceCents: 1000,
          availableStock: 0,
          status: 'LIVE',
        }),
      }).then(async (r) => ({ status: r.status, body: await r.json() }));
      const prod = created.body?.data || created.body;
      const slug = prod?.slug;
      const id = prod?.id;
      if (id && slug) {
        const del = await fetch(`${API}/admin/products/${id}`, {
          method: 'DELETE',
          headers: { authorization: `Bearer ${token}`, 'x-requested-with': 'XMLHttpRequest' },
        });
        const head = await fetch(`${STORE}/products/${slug}`, { method: 'GET' });
        await page
          .goto(`${STORE}/products/${slug}`, { waitUntil: 'domcontentloaded', timeout: 45000 })
          .catch(() => null);
        await page.screenshot({ path: join(evidence, '08-gone.png') });
        record(
          'ui.soft_delete_gone',
          del.status < 300 && (head.status === 410 || head.status === 404) ? 'PASS' : 'FAIL',
          `del=${del.status} page=${head.status}`,
        );
      } else {
        record('ui.soft_delete_gone', 'FAIL', `create=${created.status}`, { body: created.body });
      }
    } else {
      record('ui.soft_delete_gone', 'UNRESOLVED', 'admin or product missing');
    }
  }

  {
    const adminPage = await ctx.newPage();
    const res = await adminPage.goto(ADMIN, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await adminPage.screenshot({ path: join(evidence, '09-admin.png'), fullPage: true });
    const text = await adminPage.locator('body').innerText();
    record(
      'ui.admin_loads',
      res && res.status() < 500 && text.length > 20 ? 'PASS' : 'FAIL',
      `status=${res?.status()}`,
    );
    const email = adminPage
      .locator('input[type="email"], input[name="email"], input[formcontrolname="email"]')
      .first();
    const pass = adminPage.locator('input[type="password"]').first();
    if (await email.count()) {
      await email.fill('admin@exir.test');
      await pass.fill('R3-Admin-Passw0rd-NotPlaceholder!');
      await adminPage.screenshot({ path: join(evidence, '10-admin-filled.png') });
      const submit = adminPage.locator('button[type="submit"]').first();
      if (await submit.count()) {
        await submit.click();
        await adminPage.waitForTimeout(2500);
        await adminPage.screenshot({ path: join(evidence, '11-admin-after-login.png'), fullPage: true });
        const after = await adminPage.locator('body').innerText();
        record(
          'ui.admin_login',
          /dashboard|لوحة|orders|منتج|logout|خروج|revenue/i.test(after) ? 'PASS' : 'FAIL',
          `url=${adminPage.url()}`,
        );
      } else {
        record('ui.admin_login', 'UNRESOLVED', 'no submit button');
      }
    } else {
      record('ui.admin_login', 'UNRESOLVED', 'no email input — SPA may need hash route');
    }
    await adminPage.close();
  }

  record(
    'ui.csp_violations',
    cspViolations.length === 0 ? 'PASS' : 'FAIL',
    `count=${cspViolations.length}`,
    { samples: cspViolations.slice(0, 5) },
  );

  await browser.close();
  const summary = {
    at: new Date().toISOString(),
    store: STORE,
    admin: ADMIN,
    pass: results.filter((r) => r.status === 'PASS').length,
    fail: results.filter((r) => r.status === 'FAIL').length,
    unresolved: results.filter((r) => r.status === 'UNRESOLVED').length,
    results,
  };
  writeFileSync(join(evidence, 'ui-cycle.json'), JSON.stringify(summary, null, 2));
  console.log(JSON.stringify({ pass: summary.pass, fail: summary.fail, unresolved: summary.unresolved }, null, 2));
  process.exit(summary.fail > 0 ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
