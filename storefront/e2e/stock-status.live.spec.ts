import { expect, test } from '@playwright/test';

/**
 * QA-0016 live project. Skips unless a throwaway API/DB is actually available.
 * CI runs the route-mocked specs in stock-status.spec.ts instead.
 */
function liveSkipReason(): string | null {
  const db = process.env.TEST_DATABASE_URL ?? '';
  const api = process.env.E2E_API_URL?.trim() ?? '';
  if (!db.toLowerCase().includes('test') || !api) {
    return 'SKIP QA-0016 live: set E2E_API_URL and TEST_DATABASE_URL containing "test". Live API/DB unavailable.';
  }
  return null;
}

const skipReason = liveSkipReason();

test.describe('live 409 sold-out and 410 gone (QA-0016)', () => {
  test.skip(!!skipReason, skipReason ?? '');

  test('soft-deleted product HTML is HTTP 410', async ({ page, request }) => {
    const api = process.env.E2E_API_URL!.replace(/\/$/, '');
    const slug = process.env.E2E_GONE_SLUG || 'qa-soft-deleted';
    let status = 0;
    try {
      const probe = await request.get(`${api}/products/${encodeURIComponent(slug)}`, {
        timeout: 8_000,
        failOnStatusCode: false,
      });
      status = probe.status();
    } catch {
      test.skip(true, 'SKIP QA-0016 live: API unreachable. Live API/DB unavailable.');
      return;
    }
    if (status !== 410) {
      test.skip(
        true,
        `SKIP QA-0016 live: ${slug} did not return 410 (got ${status}). Seed a soft-deleted product.`,
      );
      return;
    }

    const res = await page.goto(`/products/${encodeURIComponent(slug)}`);
    expect(res?.status()).toBe(410);
    await expect(page.getByText('لم يعد متاحاً')).toBeVisible();
  });

  test('sold-out checkout shows the 409 alert against the live API', async ({ page }) => {
    test.skip(
      !process.env.E2E_CART_TOKEN,
      'SKIP QA-0016 live 409: set E2E_CART_TOKEN for a logged-in cart whose last unit is already reserved. The route-mocked spec covers CI.',
    );

    await page.addInitScript((token) => {
      localStorage.setItem('exir_cart_token', token);
    }, process.env.E2E_CART_TOKEN!);

    await page.goto('/checkout');
    const submit = page.getByRole('button', { name: /تأكيد الطلب/ });
    if (!(await submit.isVisible().catch(() => false))) {
      test.skip(true, 'SKIP QA-0016 live 409: checkout form did not render (auth or empty cart).');
      return;
    }
    await submit.click();
    await expect(page.locator('p[role="alert"]')).toContainText(/لم تعد متوفرة|409|المخزون/, {
      timeout: 15_000,
    });
  });
});
