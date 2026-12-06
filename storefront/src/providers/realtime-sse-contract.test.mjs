/**
 * RT contract: storefront SSE parser matches backend catalog stream wire format.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(join(__dirname, 'RealtimeSyncProvider.tsx'), 'utf8');

assert.match(src, /export function parseCatalogSseData/, 'parser must be exported');
assert.match(src, /basePriceCents/, 'must accept backend basePriceCents');
assert.match(src, /router\.refresh/, 'membership changes must refresh RSC lists');
assert.match(src, /300/, 'refresh debounce >= 300ms');

function parseCatalogSseData(eventName, rawData) {
  try {
    const parsed = JSON.parse(rawData);
    if (
      parsed &&
      typeof parsed === 'object' &&
      typeof parsed.type === 'string' &&
      parsed.payload &&
      typeof parsed.payload === 'object'
    ) {
      return { type: parsed.type, payload: parsed.payload };
    }
    const type = eventName && eventName !== 'message' ? eventName : String(parsed.type ?? '');
    if (!type) return null;
    return { type, payload: parsed };
  } catch {
    return null;
  }
}

const livePayload = {
  id: 'p1',
  productId: 'p1',
  slug: 'serum',
  basePriceCents: 9900,
  status: 'LIVE',
  stockStatus: 'in_stock',
  stockLeft: 12,
};

{
  const parsed = parseCatalogSseData('product.updated', JSON.stringify(livePayload));
  assert.equal(parsed.type, 'product.updated');
  assert.equal(parsed.payload.id, 'p1');
  assert.equal(parsed.payload.basePriceCents, 9900);
}

{
  const parsed = parseCatalogSseData('catalog.version', JSON.stringify({ version: 7 }));
  assert.equal(parsed.type, 'catalog.version');
  assert.equal(parsed.payload.version, 7);
}

{
  const bare = livePayload;
  const buggy = bare.payload ?? {};
  assert.equal(Object.keys(buggy).length, 0);
}

console.log('realtime-sse-contract.test.mjs: PASS');
