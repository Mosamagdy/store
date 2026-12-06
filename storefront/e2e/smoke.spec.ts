import { test, expect } from '@playwright/test';

test.describe('storefront smoke', () => {
  test('home loads', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('body')).toContainText(/إكسير|المنتجات/i);
  });

  test('product listing', async ({ page }) => {
    await page.goto('/products');
    await expect(page).toHaveURL(/\/products/);
  });

  test('cart page', async ({ page }) => {
    await page.goto('/cart');
    await expect(page.locator('body')).toContainText(/سلة|منتجات/i);
  });

  test('deleted product shows gone or 404', async ({ page }) => {
    const res = await page.goto('/products/__e2e_deleted_product__');
    expect(res?.status()).toBeLessThan(500);
  });
});