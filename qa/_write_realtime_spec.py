from pathlib import Path

OUT = Path(__file__).resolve().parents[1] / "storefront" / "e2e" / "realtime.spec.ts"

OUT.write_text(
    """import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';

/** Permanent realtime suite against production local stack. */
const API = (process.env.E2E_API_URL || 'http://127.0.0.1:3000/api/v1').replace(/\\/$/, '');
const STORE =
  process.env.E2E_STOREFRONT_URL ||
  process.env.STOREFRONT_URL ||
  process.env.PLAYWRIGHT_BASE_URL ||
  '';

if (/:3001\\b/.test(API) || /:3001\\b/.test(STORE)) {
  throw new Error('REFUSING :3001');
}

const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL || 'admin@exir.test';
const ADMIN_PASSWORD =
  process.env.E2E_ADMIN_PASSWORD || 'R3-Admin-Passw0rd-NotPlaceholder!';

async function adminToken(request: APIRequestContext): Promise<string> {
  const body = await request
    .post(`${API}/auth/login`, {
      data: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
      headers: { 'x-requested-with': 'XMLHttpRequest' },
    })
    .then((r) => r.json());
  const token = body.data?.accessToken || body.data?.tokens?.accessToken;
  if (!token) throw new Error('admin login failed');
  return token as string;
}

async function firstCategoryId(request: APIRequestContext, token: string): Promise<string> {
  const cats = await request
    .get(`${API}/admin/categories`, { headers: { Authorization: `Bearer ${token}` } })
    .then((r) => r.json());
  const id = (cats.data || [])[0]?.id as string | undefined;
  if (!id) throw new Error('no category');
  return id;
}

async function createLiveProduct(
  request: APIRequestContext,
  token: string,
  categoryId: string,
  overrides: Record<string, unknown> = {},
) {
  const stamp = Date.now();
  const slug = `rt-${stamp}-${randomUUID().slice(0, 6)}`;
  const nameEn =
    (overrides.nameEn as string | undefined) || `RT Live ${stamp} ${randomUUID().slice(0, 4)}`;
  const res = await request.post(`${API}/admin/products`, {
    headers: {
      Authorization: `Bearer ${token}`,
      'x-requested-with': 'XMLHttpRequest',
    },
    data: {
      sku: `RT${stamp}`.slice(0, 20),
      slug,
      nameEn,
      nameAr: `RT AR ${stamp}`,
      categoryId,
      basePriceCents: 7700,
      availableStock: 5,
      status: 'LIVE',
      ...overrides,
      nameEn,
    },
  });
  const body = await res.json();
  return {
    status: res.status(),
    id: body.data?.id as string,
    slug,
    nameEn,
    body,
    respondedAt: Date.now(),
  };
}

async function waitForText(page: Page, needle: string, timeoutMs: number): Promise<number | null> {
  const start = Date.now();
  const deadline = start + timeoutMs;
  while (Date.now() < deadline) {
    const hit = await page.evaluate((n) => document.body?.innerText?.includes(n) || false, needle);
    if (hit) return Date.now() - start;
    await page.waitForTimeout(100);
  }
  return null;
}

test.describe('realtime catalogue (production)', () => {
  test.skip(!STORE, 'E2E_STOREFRONT_URL / STOREFRONT_URL not set');
  test.describe.configure({ mode: 'serial', timeout: 120_000 });

  test('create+publish appears on open /products without reload', async ({ browser, request }) => {
    const token = await adminToken(request);
    const categoryId = await firstCategoryId(request, token);
    const storeCtx = await browser.newContext();
    const storePage = await storeCtx.newPage();
    await storePage.goto(`${STORE}/products`, { waitUntil: 'domcontentloaded', timeout: 60_000 });

    const created = await createLiveProduct(request, token, categoryId);
    expect(created.status).toBeLessThan(300);
    expect(created.id).toBeTruthy();

    const domMs = await waitForText(storePage, created.nameEn, 5_000);
    expect(domMs, `DOM latency for ${created.nameEn}`).not.toBeNull();
    expect(domMs!).toBeLessThanOrEqual(2000);

    const apiStart = Date.now();
    let apiMs: number | null = null;
    while (Date.now() - apiStart < 3000) {
      const res = await request.get(
        `${API}/products?q=${encodeURIComponent(created.nameEn)}&limit=5`,
      );
      const data = await res.json();
      const list = data.data || [];
      if (
        list.some(
          (p: { slug?: string; nameEn?: string; name?: string }) =>
            p.slug === created.slug || p.nameEn === created.nameEn || p.name === created.nameEn,
        )
      ) {
        apiMs = Date.now() - apiStart;
        break;
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    expect(apiMs).not.toBeNull();
    expect(apiMs!).toBeLessThanOrEqual(2000);
    await storeCtx.close();
  });

  test('edit price updates open listing without reload', async ({ browser, request }) => {
    const token = await adminToken(request);
    const categoryId = await firstCategoryId(request, token);
    const nameEn = `RT Price ${Date.now()}`;
    const created = await createLiveProduct(request, token, categoryId, {
      basePriceCents: 5000,
      nameEn,
    });
    const storeCtx = await browser.newContext();
    const storePage = await storeCtx.newPage();
    await storePage.goto(`${STORE}/products`, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    await waitForText(storePage, nameEn, 8_000);
    const patchRes = await request.patch(`${API}/admin/products/${created.id}`, {
      headers: { Authorization: `Bearer ${token}`, 'x-requested-with': 'XMLHttpRequest' },
      data: { basePriceCents: 12300 },
    });
    expect(patchRes.status()).toBeLessThan(300);
    const t0 = Date.now();
    const ok = await storePage
      .waitForFunction(
        ({ name, cents }) => {
          const text = document.body?.innerText || '';
          if (!text.includes(name)) return false;
          return text.includes(String(Math.round(cents / 100)));
        },
        { name: nameEn, cents: 12300 },
        { timeout: 5_000 },
      )
      .then(() => Date.now() - t0)
      .catch(() => null);
    expect(ok).not.toBeNull();
    expect(ok!).toBeLessThanOrEqual(2000);
    await storeCtx.close();
  });

  test('archive removes from open list; soft-delete page is 410', async ({ browser, request }) => {
    const token = await adminToken(request);
    const categoryId = await firstCategoryId(request, token);
    const created = await createLiveProduct(request, token, categoryId);
    const storeCtx = await browser.newContext();
    const storePage = await storeCtx.newPage();
    await storePage.goto(`${STORE}/products`, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    expect(await waitForText(storePage, created.nameEn, 8_000)).not.toBeNull();
    await request.patch(`${API}/admin/products/${created.id}/status`, {
      headers: { Authorization: `Bearer ${token}`, 'x-requested-with': 'XMLHttpRequest' },
      data: { status: 'ARCHIVED' },
    });
    const goneDom = await storePage
      .waitForFunction(
        (name) => !(document.body?.innerText || '').includes(name),
        created.nameEn,
        { timeout: 5_000 },
      )
      .then(() => true)
      .catch(() => false);
    expect(goneDom).toBeTruthy();
    await request.delete(`${API}/admin/products/${created.id}`, {
      headers: { Authorization: `Bearer ${token}`, 'x-requested-with': 'XMLHttpRequest' },
    });
    const html = await request.get(`${STORE}/products/${created.slug}`);
    expect(html.status()).toBe(410);
    await storeCtx.close();
  });

  test('stock to 0 flips sold-out on open product page', async ({ browser, request }) => {
    const token = await adminToken(request);
    const categoryId = await firstCategoryId(request, token);
    const nameEn = `RT Stock ${Date.now()}`;
    const created = await createLiveProduct(request, token, categoryId, {
      availableStock: 1,
      nameEn,
    });
    const a = await browser.newContext();
    const pageA = await a.newPage();
    await pageA.goto(`${STORE}/products/${created.slug}`, {
      waitUntil: 'domcontentloaded',
      timeout: 60_000,
    });
    await request.patch(`${API}/admin/products/${created.id}`, {
      headers: { Authorization: `Bearer ${token}`, 'x-requested-with': 'XMLHttpRequest' },
      data: { availableStock: 0 },
    });
    const t0 = Date.now();
    const soldOut = await pageA
      .waitForFunction(
        () => /sold out|Sold out|\\u0646\\u0641\\u062f|\\u063a\\u064a\\u0631 \\u0645\\u062a\\u0648\\u0641\\u0631/i.test(document.body?.innerText || ''),
        { timeout: 5_000 },
      )
      .then(() => Date.now() - t0)
      .catch(() => null);
    expect(soldOut).not.toBeNull();
    expect(soldOut!).toBeLessThanOrEqual(2000);
    await a.close();
  });

  test('admin stream fake bearer is 401', async ({ request }) => {
    const fake = await request.get(`${API}/admin/stream`, {
      headers: { Authorization: 'Bearer totally-fake' },
    });
    expect([401, 403]).toContain(fake.status());
  });
});
""",
    encoding="utf-8",
)
print(f"wrote {OUT} ({OUT.stat().st_size} bytes)")
