import { test, expect, type Page } from '@playwright/test';
import { buildContentSecurityPolicy } from '../src/lib/csp';

/**
 * QA-0034: load storefront routes under the production CSP and fail on violations.
 * Injects the prod policy via route fulfillment so CI can run without a prod build.
 */
function harnessApiOrigin(): string {
  const raw =
    process.env.E2E_API_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'https://api.elixir.example';
  try {
    return new URL(raw).origin;
  } catch {
    return 'https://api.elixir.example';
  }
}

const API_ORIGIN = harnessApiOrigin();
const UPLOAD_HOST = (() => {
  try {
    return new URL(API_ORIGIN).hostname;
  } catch {
    return 'api.elixir.example';
  }
})();

const PROD_CSP = buildContentSecurityPolicy({
  isProduction: true,
  apiOrigin: API_ORIGIN,
  cdnHost: undefined,
  uploadHost: UPLOAD_HOST,
});

async function attachCspViolationCollector(page: Page) {
  await page.addInitScript(() => {
    (window as unknown as { __cspViolations?: unknown[] }).__cspViolations = [];
    document.addEventListener('securitypolicyviolation', (e) => {
      (window as unknown as { __cspViolations: unknown[] }).__cspViolations.push({
        violatedDirective: e.violatedDirective,
        blockedURI: e.blockedURI,
        effectiveDirective: e.effectiveDirective,
        sourceFile: e.sourceFile,
        lineNumber: e.lineNumber,
      });
    });
  });
}

async function applyProdCsp(page: Page) {
  await page.route('**/*', async (route) => {
    const request = route.request();
    if (request.resourceType() === 'document') {
      const response = await route.fetch();
      const headers = {
        ...response.headers(),
        'content-security-policy': PROD_CSP,
      };
      // Drop Report-Only so only the enforced policy applies.
      delete (headers as Record<string, string>)['content-security-policy-report-only'];
      await route.fulfill({ response, headers });
      return;
    }
    await route.continue();
  });
}

async function expectNoCspViolations(page: Page) {
  const violations = await page.evaluate(
    () => (window as unknown as { __cspViolations?: unknown[] }).__cspViolations ?? [],
  );
  expect(violations, `CSP violations: ${JSON.stringify(violations)}`).toEqual([]);
}

test.describe('production CSP (QA-0034)', () => {
  test.beforeEach(async ({ page }) => {
    // Prod policy must never allow eval. Loopback apiOrigin is OK only when the
    // harness points E2E_API_URL at the local test API (connect-src must match SSE).
    expect(PROD_CSP).not.toMatch(/unsafe-eval/);
    if (!/localhost|127\.0\.0\.1/.test(API_ORIGIN)) {
      expect(PROD_CSP).not.toMatch(/localhost|127\.0\.0\.1/);
    }
    expect(PROD_CSP).toContain('accept.paymob.com');
    expect(PROD_CSP).toContain(API_ORIGIN);
    await attachCspViolationCollector(page);
    // Against the :3011 prod harness, exercise the server's baked CSP headers;
    // route injection is for CI without a running next start.
    const useServerCsp = /^https?:\/\/(127\.0\.0\.1|localhost):3011/i.test(
      process.env.PLAYWRIGHT_BASE_URL || '',
    );
    if (!useServerCsp) {
      await applyProdCsp(page);
    }
  });

  for (const path of ['/', '/products', '/cart', '/checkout'] as const) {
    test(`${path} loads without CSP violations`, async ({ page }) => {
      const res = await page.goto(path, { waitUntil: 'domcontentloaded' });
      expect(res?.status() ?? 0).toBeLessThan(500);
      // Give late script/style evaluations a beat to report violations.
      await page.waitForTimeout(500);
      await expectNoCspViolations(page);
    });
  }
});
