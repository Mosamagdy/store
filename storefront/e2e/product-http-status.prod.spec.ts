import { test, expect } from '@playwright/test';

/**
 * R4-0001: production-build HTTP status for product documents.
 * Requires live API + storefront (`E2E_STOREFRONT_URL`, `E2E_API_URL`).
 */
const store = process.env.E2E_STOREFRONT_URL || process.env.STOREFRONT_URL || '';
const api = process.env.E2E_API_URL || 'http://127.0.0.1:3000/api/v1';

test.describe('R4-0001 product HTTP status (production)', () => {
  test.skip(!store, 'E2E_STOREFRONT_URL not set');

  test('existing LIVE slug is HTTP 200', async ({ request }) => {
    const list = await request.get(`${api}/products?limit=1`);
    expect(list.ok()).toBeTruthy();
    const body = await list.json();
    const slug = (body.data || body)[0]?.slug;
    expect(slug).toBeTruthy();
    const res = await request.get(`${store}/products/${slug}`);
    expect(res.status()).toBe(200);
  });

  test('never-existed slug is HTTP 404 with noindex', async ({ request }) => {
    const res = await request.get(`${store}/products/r4-never-existed-${Date.now()}`);
    expect(res.status()).toBe(404);
    const robots = res.headers()['x-robots-tag'] || '';
    const html = await res.text();
    expect(robots.includes('noindex') || html.includes('noindex')).toBeTruthy();
  });

  test('soft-deleted slug is HTTP 410 with noindex', async ({ request }) => {
    const loginBody = await request
      .post(`${api}/auth/login`, {
        data: {
          email: 'admin@exir.test',
          password: 'R3-Admin-Passw0rd-NotPlaceholder!',
        },
        headers: { 'x-requested-with': 'XMLHttpRequest' },
      })
      .then((r) => r.json());
    const access = loginBody.data?.accessToken || loginBody.data?.tokens?.accessToken;
    expect(access).toBeTruthy();

    const cats = await request
      .get(`${api}/admin/categories`, { headers: { Authorization: `Bearer ${access}` } })
      .then((r) => r.json());
    const categoryId = (cats.data || [])[0]?.id;
    expect(categoryId).toBeTruthy();

    const slug = `r4-gone-${Date.now()}`;
    const created = await request.post(`${api}/admin/products`, {
      headers: {
        Authorization: `Bearer ${access}`,
        'x-requested-with': 'XMLHttpRequest',
      },
      data: {
        sku: `R4G${Date.now()}`.slice(0, 20),
        slug,
        nameEn: 'R4 Gone',
        nameAr: 'محذوف',
        categoryId,
        basePriceCents: 1000,
        availableStock: 0,
        status: 'LIVE',
      },
    });
    expect(created.status()).toBeLessThan(300);
    const product = (await created.json()).data;
    const del = await request.delete(`${api}/admin/products/${product.id}`, {
      headers: { Authorization: `Bearer ${access}`, 'x-requested-with': 'XMLHttpRequest' },
    });
    expect(del.status()).toBeLessThan(300);

    const apiGone = await request.get(`${api}/products/${slug}`);
    expect(apiGone.status()).toBe(410);

    const res = await request.get(`${store}/products/${slug}`);
    expect(res.status()).toBe(410);
    const html = await res.text();
    expect(html).toMatch(/410|لم يعد/);
    expect(html).toMatch(/noindex/);
  });
});
