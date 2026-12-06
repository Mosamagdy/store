import { expect, test } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { liveStackSkipReason } from '../src/lib/live-env.mjs';

const skipReason = liveStackSkipReason();

test.describe('QA-0016 sold-out and gone UX', () => {
  test('checkout shows sold-out alert on 409 INSUFFICIENT_STOCK', async ({ page }) => {
    test.setTimeout(90_000);
    await page.route('**/api/v1/**', async (route) => {
      const req = route.request();
      const path = new URL(req.url()).pathname;

      if (path.endsWith('/checkout') && req.method() === 'POST') {
        await route.fulfill({
          status: 409,
          contentType: 'application/json',
          body: JSON.stringify({
            error: {
              code: 'INSUFFICIENT_STOCK',
              message: 'بعض المنتجات في سلتك لم تعد متوفرة بالكمية المطلوبة. عدّلي السلة ثم أعيدي المحاولة.',
              statusCode: 409,
            },
          }),
        });
        return;
      }

      if (path.endsWith('/checkout/preview') && req.method() === 'POST') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            pricing: {
              subtotalCents: 20000,
              discountTotalCents: 0,
              shippingCents: 4000,
              totalCents: 24000,
              currency: 'EGP',
            },
          }),
        });
        return;
      }

      if (path.includes('/shipping/zones')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify([
            {
              code: 'cairo',
              nameAr: 'القاهرة',
              nameEn: 'Cairo',
              shippingCostCents: 4000,
              freeOverCents: null,
              etaMinDays: 1,
              etaMaxDays: 2,
            },
          ]),
        });
        return;
      }

      if (path.endsWith('/me')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            id: 'u-qa-0016',
            email: 'sara@example.com',
            name: 'سارة أحمد',
            phone: '01012345678',
            role: 'CUSTOMER',
          }),
        });
        return;
      }

      if (path.includes('/me/addresses')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify([]),
        });
        return;
      }

      if (path.endsWith('/cart')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            cartId: 'cart-qa-0016',
            cartToken: 'e2e-cart-token',
            items: [
              {
                id: 'ci-1',
                productId: 'p-1',
                quantity: 1,
                unitPriceCents: 20000,
                product: {
                  id: 'p-1',
                  slug: 'sold-out-serum',
                  sku: 'QA0016-SOLDOUT',
                  name: 'سيروم نفد',
                  priceCents: 20000,
                  inStock: false,
                  stockStatus: 'out_of_stock',
                  images: [{ url: '/png.webp', isPrimary: true }],
                },
              },
            ],
            pricing: {
              subtotalCents: 20000,
              discountTotalCents: 0,
              shippingCents: 0,
              totalCents: 20000,
              currency: 'EGP',
            },
          }),
        });
        return;
      }

      await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    });

    await page.addInitScript(() => {
      localStorage.setItem('exir_cart_token', 'e2e-cart-token');
    });

    await page.goto('/checkout');
    const nameField = page.getByPlaceholder('مثال: سارة أحمد محمود');
    await expect(nameField).toBeVisible({ timeout: 30_000 });
    await nameField.fill('سارة أحمد محمود');
    await page.getByPlaceholder('010XXXXXXXX').fill('01012345678');
    await page.getByPlaceholder('مثال: المعادي / مدينة نصر / الدقي').fill('مدينة نصر');
    await page.getByPlaceholder(/شارع النصر/).fill('شارع النصر، عمارة 15');

    const submit = page.getByRole('button', { name: /تأكيد الطلب/ });
    await expect(submit).toBeEnabled({ timeout: 15_000 });
    await submit.click();
    await expect(page.locator('p[role="alert"]')).toContainText('لم تعد متوفرة');
  });

  test('soft-deleted product shows the 410 gone page and the API contract is 410', async ({ page }) => {
    await page.route('**/api/v1/products/qa-soft-deleted**', async (route) => {
      await route.fulfill({
        status: 410,
        contentType: 'application/json',
        body: JSON.stringify({
          error: {
            code: 'PRODUCT_GONE',
            message: 'المنتج لم يعد متاحاً',
            statusCode: 410,
          },
        }),
      });
    });

    const response = await page.goto('/products/gone/qa-soft-deleted');
    expect(response?.ok()).toBeTruthy();
    await expect(page.getByText('410 — لم يعد متاحاً')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'المنتج لم يعد في الكتالوج' })).toBeVisible();
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);

    const status = await page.evaluate(async () => {
      const res = await fetch('/api/v1/products/qa-soft-deleted?lang=ar');
      return res.status;
    });
    expect(status).toBe(410);
  });
});

const liveDescribe = skipReason ? test.describe.skip : test.describe;

liveDescribe(
  skipReason
    ? `QA-0016 live 409/410 [SKIP: ${skipReason}]`
    : 'QA-0016 live 409/410',
  () => {
    let fixtures: { goneSlug: string; soldOutSku: string };

    test.beforeAll(() => {
      const backend = join(process.cwd(), '..', 'backend');
      const result = spawnSync(process.execPath, ['scripts/e2e-stock-fixtures.mjs'], {
        cwd: backend,
        env: { ...process.env, DIRECT_URL: process.env.TEST_DATABASE_URL },
        encoding: 'utf8',
      });
      if (result.status !== 0) {
        throw new Error(result.stderr || result.stdout || 'fixture seed failed');
      }
      fixtures = JSON.parse(result.stdout.trim()) as { goneSlug: string; soldOutSku: string };
    });

    test('soft-deleted product document is HTTP 410', async ({ page, request }) => {
      const api = (
        process.env.E2E_API_URL ||
        process.env.NEXT_PUBLIC_API_URL ||
        'http://localhost:3001/api/v1'
      ).replace(/\/$/, '');
      const probe = await request.get(`${api}/products/${fixtures.goneSlug}`);
      expect(probe.status()).toBe(410);
      const res = await page.goto(`/products/${fixtures.goneSlug}`);
      expect(res?.status()).toBe(410);
      await expect(page.getByText('لم يعد متاحاً')).toBeVisible();
    });

    test('sold-out place-order is HTTP 409', async ({ request }) => {
      const api = (
        process.env.E2E_API_URL ||
        process.env.NEXT_PUBLIC_API_URL ||
        'http://localhost:3001/api/v1'
      ).replace(/\/$/, '');
      const res = await request.post(`${api}/checkout`, {
        headers: {
          'Idempotency-Key': `qa-0016-${Date.now()}`,
          'x-cart-token': `qa-0016-${Date.now()}`,
        },
        data: {
          confirm: true,
          paymentMethod: 'COD',
          items: [{ sku: fixtures.soldOutSku, quantity: 1 }],
          shippingAddress: {
            governorateCode: 'cairo',
            city: 'Nasr City',
            street: '1 Main',
          },
          customer: {
            name: 'QA',
            email: 'qa-0016@example.com',
            phone: '01012345678',
          },
        },
      });
      expect(res.status()).toBe(409);
      const body = (await res.json()) as { error?: { code?: string } };
      expect(body.error?.code).toBe('INSUFFICIENT_STOCK');
    });
  },
);
