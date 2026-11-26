import { readFileSync } from 'node:fs';
import { join } from 'node:path';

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
    expect(src).toMatch(/limit:\s*1200/);
    expect(src).toMatch(/limit:\s*600/);
  });
});
