import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));

/**
 * FIN-0003 / RT-0006: public catalogue must use generous Throttle, never SkipThrottle.
 */
describe('products controller throttle contract', () => {
  const src = readFileSync(join(__dirname, 'products.controller.ts'), 'utf8');

  it('does not SkipThrottle the whole controller', () => {
    expect(src).not.toMatch(/@SkipThrottle\(\)/);
  });

  it('applies per-route Throttle with Cache interceptor', () => {
    expect(src).toMatch(/@Throttle\(/);
    expect(src).toMatch(/CatalogueHttpCacheInterceptor/);
    expect(src).toMatch(/PUBLIC_CATALOGUE_THROTTLE/);
    expect(src).toMatch(/PUBLIC_DETAIL_THROTTLE/);
  });

  it('documents separated throttle tiers (FIN-0005)', () => {
    const tiers = readFileSync(join(__dirname, 'catalogue-throttle.constants.ts'), 'utf8');
    expect(tiers).toMatch(/PUBLIC_CATALOGUE_THROTTLE/);
    expect(tiers).toMatch(/PUBLIC_SEARCH_THROTTLE/);
    expect(tiers).toMatch(/limit:\s*300/);
    expect(tiers).toMatch(/limit:\s*600/);
    expect(tiers).toMatch(/limit:\s*1200/);
  });
});
