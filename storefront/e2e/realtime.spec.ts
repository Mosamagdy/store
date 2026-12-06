import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';

/** Permanent realtime suite against production local stack. */
const API = (process.env.E2E_API_URL || 'http://127.0.0.1:3000/api/v1').replace(/\/$/, '');
const STORE =
  process.env.E2E_STOREFRONT_URL ||
  process.env.STOREFRONT_URL ||
  process.env.PLAYWRIGHT_BASE_URL ||
  '';

if (/:3001\b/.test(API) || /:3001\b/.test(STORE)) {
  throw new Error('REFUSING :3001');
}

const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL || 'admin@exir.test';
const ADMIN_PASSWORD =
  process.env.E2E_ADMIN_PASSWORD || 'R3-Admin-Passw0rd-NotPlaceholder!';

let cachedAdminToken: string | null = null;

async function adminToken(request: APIRequestContext): Promise<string> {
  if (cachedAdminToken) return cachedAdminToken;
  let lastErr = 'admin login failed';
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await request.post(`${API}/auth/login`, {
      data: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
      headers: { 'x-requested-with': 'XMLHttpRequest' },
    });
    if (res.status() === 429) {
      lastErr = 'admin login throttled';
      await new Promise((r) => setTimeout(r, 15_000));
      continue;
    }
    const body = await res.json();
    const token = body.data?.accessToken || body.data?.tokens?.accessToken;
    if (token) {
      cachedAdminToken = token as string;
      return cachedAdminToken;
    }
    lastErr = `admin login failed status=${res.status()}`;
    break;
  }
  throw new Error(lastErr);
}

/** Price on cards uses ar-EG numerals via formatPrice. */
function priceNeedles(cents: number): string[] {
  const major = Math.round(cents / 100);
  const western = String(major);
  const eastern = western.replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]!);
  return [western, eastern];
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

/** Wait until catalogue EventSource is open (or polling fallback). Fixes create flake. */
async function waitForCatalogLive(page: Page, timeoutMs = 20_000): Promise<string> {
  await page.waitForFunction(
    () => {
      const v = document.documentElement.dataset.catalogSse;
      return v === 'open' || v === 'polling';
    },
    { timeout: timeoutMs },
  );
  return page.evaluate(() => document.documentElement.dataset.catalogSse || '');
}

test.describe('realtime catalogue (production)', () => {
  test.skip(!STORE, 'E2E_STOREFRONT_URL / STOREFRONT_URL not set');
  test.describe.configure({ mode: 'serial', timeout: 120_000 });

  test('create+publish appears on open /products without reload', async ({ browser, request }) => {
    const token = await adminToken(request);
    const categoryId = await firstCategoryId(request, token);
    const storeCtx = await browser.newContext();
    const storePage = await storeCtx.newPage();
    await storePage.goto(`${STORE}/products?sortBy=newest`, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    const liveMode = await waitForCatalogLive(storePage);
    expect(['open', 'polling']).toContain(liveMode);

    const created = await createLiveProduct(request, token, categoryId);
    expect(created.status).toBeLessThan(300);
    expect(created.id).toBeTruthy();

    const tDom = Date.now();
    const domMs = await storePage
      .waitForFunction(
        (slug) => {
          const hrefHit = !!document.querySelector(`a[href*="/products/${slug}"]`);
          const textHit = (document.body?.innerText || '').includes(slug);
          return hrefHit || textHit;
        },
        created.slug,
        { timeout: 8_000 },
      )
      .then(() => Date.now() - tDom)
      .catch(() => null);
    expect(domMs, `DOM latency for ${created.slug}`).not.toBeNull();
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
    const stamp = Date.now();
    const nameEn = `RT Price ${stamp}`;
    const nameAr = `سعر قياس ${stamp}`;
    const created = await createLiveProduct(request, token, categoryId, {
      basePriceCents: 5000,
      nameEn,
      nameAr,
    });
    const storeCtx = await browser.newContext();
    const storePage = await storeCtx.newPage();
    await storePage.goto(`${STORE}/products?sortBy=newest`, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    await waitForCatalogLive(storePage);
    await storePage
      .waitForFunction(
        (slug) => !!document.querySelector(`a[href*="/products/${slug}"]`),
        created.slug,
        { timeout: 10_000 },
      )
      .catch(() => null);
    const patchRes = await request.patch(`${API}/admin/products/${created.id}`, {
      headers: { Authorization: `Bearer ${token}`, 'x-requested-with': 'XMLHttpRequest' },
      data: { basePriceCents: 12300 },
    });
    expect(patchRes.status()).toBeLessThan(300);
    const needles = priceNeedles(12300);
    const t0 = Date.now();
    const ok = await storePage
      .waitForFunction(
        ({ slug, needles: ns }) => {
          const a = document.querySelector(`a[href*="/products/${slug}"]`);
          if (!a) return false;
          const root =
            a.closest('[class*="rounded"]') || a.parentElement?.parentElement || a.parentElement;
          const text = root?.textContent || '';
          return ns.some((n) => text.includes(n));
        },
        { slug: created.slug, needles },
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
    const storeCtx = await browser.newContext();
    const storePage = await storeCtx.newPage();
    await storePage.goto(`${STORE}/products?sortBy=newest`, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    await waitForCatalogLive(storePage);
    const created = await createLiveProduct(request, token, categoryId);
    expect(created.status).toBeLessThan(300);
    await storePage.waitForFunction(
      (slug) => !!document.querySelector(`a[href*="/products/${slug}"]`),
      created.slug,
      { timeout: 5_000 },
    );
    await request.patch(`${API}/admin/products/${created.id}/status`, {
      headers: { Authorization: `Bearer ${token}`, 'x-requested-with': 'XMLHttpRequest' },
      data: { status: 'ARCHIVED' },
    });
    const goneDom = await storePage
      .waitForFunction(
        (slug) => !document.querySelector(`a[href*="/products/${slug}"]`),
        created.slug,
        { timeout: 5_000 },
      )
      .then(() => true)
      .catch(() => false);
    expect(goneDom).toBeTruthy();
    const del = await request.delete(`${API}/admin/products/${created.id}`, {
      headers: { Authorization: `Bearer ${token}`, 'x-requested-with': 'XMLHttpRequest' },
    });
    expect(del.status()).toBeLessThan(300);
    const apiGone = await request.get(`${API}/products/${created.slug}`);
    expect(apiGone.status(), 'API soft-delete must be 410').toBe(410);
    let sfStatus = 0;
    const deadline = Date.now() + 8_000;
    while (Date.now() < deadline) {
      sfStatus = (await request.get(`${STORE}/products/${created.slug}`)).status();
      if (sfStatus === 410) break;
      await new Promise((r) => setTimeout(r, 250));
    }
    expect(sfStatus, 'storefront PDP after soft-delete').toBe(410);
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
    await waitForCatalogLive(pageA);
    await request.patch(`${API}/admin/products/${created.id}`, {
      headers: { Authorization: `Bearer ${token}`, 'x-requested-with': 'XMLHttpRequest' },
      data: { availableStock: 0 },
    });
    const t0 = Date.now();
    const soldOut = await pageA
      .waitForFunction(
        () => {
          const text = document.body?.innerText || '';
          if (/نفد|غير متوفر|sold out/i.test(text)) return true;
          const btn = document.querySelector('button[disabled]');
          return !!btn && /غير متوفر|نفد/i.test(btn.textContent || '');
        },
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

  test('PF-0002 deferral window: create before SSE open still appears via resync', async ({
    browser,
    request,
  }) => {
    const token = await adminToken(request);
    const categoryId = await firstCategoryId(request, token);
    const storeCtx = await browser.newContext();
    const storePage = await storeCtx.newPage();
    // Navigate, then mutate inside the PF-0002 deferral window (before ~2.5–5.5s SSE open).
    await storePage.goto(`${STORE}/products?sortBy=newest`, {
      waitUntil: 'domcontentloaded',
      timeout: 60_000,
    });
    await storePage.waitForTimeout(400);
    const created = await createLiveProduct(request, token, categoryId);
    expect(created.status).toBeLessThan(300);
    const t0 = Date.now();
    const domMs = await storePage
      .waitForFunction(
        (slug) =>
          !!document.querySelector(`a[href*="/products/${slug}"]`) ||
          (document.body?.innerText || '').includes(slug),
        created.slug,
        { timeout: 15_000 },
      )
      .then(() => Date.now() - t0)
      .catch(() => null);
    expect(domMs, `resync/deferral catch for ${created.slug}`).not.toBeNull();
    // Budget includes DeferredRealtimeProvider + SSE idle + coalesced refresh.
    expect(domMs!).toBeLessThanOrEqual(12_000);
    await storeCtx.close();
  });

  test('last unit bought elsewhere flips other open PDP to sold-out', async ({
    browser,
    request,
  }) => {
    const token = await adminToken(request);
    const categoryId = await firstCategoryId(request, token);
    const created = await createLiveProduct(request, token, categoryId, {
      availableStock: 1,
      nameEn: `RT LastUnit ${Date.now()}`,
    });
    const a = await browser.newContext();
    const b = await browser.newContext();
    const pageA = await a.newPage();
    const pageB = await b.newPage();
    await pageA.goto(`${STORE}/products/${created.slug}`, {
      waitUntil: 'domcontentloaded',
      timeout: 60_000,
    });
    await pageB.goto(`${STORE}/products/${created.slug}`, {
      waitUntil: 'domcontentloaded',
      timeout: 60_000,
    });
    await waitForCatalogLive(pageA);
    await waitForCatalogLive(pageB);
    await request.patch(`${API}/admin/products/${created.id}`, {
      headers: { Authorization: `Bearer ${token}`, 'x-requested-with': 'XMLHttpRequest' },
      data: { availableStock: 0 },
    });
    const sold = async (page: Page) =>
      page.waitForFunction(
        () => /نفد|غير متوفر|sold out/i.test(document.body?.innerText || ''),
        { timeout: 5_000 },
      );
    await Promise.all([sold(pageA), sold(pageB)]);
    await a.close();
    await b.close();
  });

  test('blocked /stream falls back to polling within 30s budget', async ({ browser, request }) => {
    const token = await adminToken(request);
    const categoryId = await firstCategoryId(request, token);
    const storeCtx = await browser.newContext();
    await storeCtx.route('**/stream/catalog**', (route) =>
      route.fulfill({ status: 503, contentType: 'application/json', body: '{"message":"blocked"}' }),
    );
    await storeCtx.route('**/stream/catalog/capacity**', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ available: false, maxPerIp: 40, maxGlobal: 2000 }),
      }),
    );
    const storePage = await storeCtx.newPage();
    await storePage.goto(`${STORE}/products?sortBy=newest`, {
      waitUntil: 'domcontentloaded',
      timeout: 60_000,
    });
    await storePage.waitForFunction(
      () => document.documentElement.dataset.catalogSse === 'polling',
      { timeout: 20_000 },
    );
    const created = await createLiveProduct(request, token, categoryId);
    // Steady poll is 30s; burst polls every 2s for ~20s after SSE death.
    const appeared = await storePage
      .waitForFunction(
        (slug) => !!document.querySelector(`a[href*="/products/${slug}"]`),
        created.slug,
        { timeout: 25_000 },
      )
      .then(() => true)
      .catch(() => false);
    expect(appeared, 'polling fallback should pick up create').toBeTruthy();
    await storeCtx.close();
  });

});

