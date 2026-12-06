import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const proxyPath = join(root, 'src/proxy.ts');
assert.ok(existsSync(proxyPath), 'Next 16 proxy.ts must exist for HTML 410/404');

const proxy = readFileSync(proxyPath, 'utf8');
assert.match(proxy, /\/products\/gone\//, 'proxy must rewrite to the gone segment');
assert.match(proxy, /\/products\/missing\//, 'proxy must rewrite missing to 404 handler');
assert.match(proxy, /getCachedProductDoc|TTL|30_000/, 'proxy must use short-TTL cache');
assert.match(proxy, /lookupProductDoc/, 'proxy must resolve slug against the API');

const goneRoute = join(root, 'src/app/(store)/products/gone/[slug]/route.ts');
assert.ok(existsSync(goneRoute), 'gone Route Handler required (not prerendered page)');
const goneSrc = readFileSync(goneRoute, 'utf8');
assert.match(goneSrc, /status:\s*410/, 'gone handler must return HTTP 410');
assert.match(goneSrc, /noindex/, 'gone handler must noindex');

const missingRoute = join(root, 'src/app/(store)/products/missing/[slug]/route.ts');
assert.ok(existsSync(missingRoute), 'missing Route Handler required');
const missingSrc = readFileSync(missingRoute, 'utf8');
assert.match(missingSrc, /status:\s*404/, 'missing handler must return HTTP 404');

assert.ok(
  !existsSync(join(root, 'src/app/(store)/products/gone/[slug]/page.tsx')),
  'gone page.tsx must be removed — use route.ts only under cacheComponents',
);

const page = readFileSync(join(root, 'src/app/(store)/products/[slug]/page.tsx'), 'utf8');
assert.match(page, /robots:\s*\{\s*index:\s*false/, 'generateMetadata must noindex gone products');

console.log('R4-0001 soft-delete HTML 410 + missing 404 via proxy Route Handlers: OK');
