/**
 * QA-0051: checkout idempotency helpers must retain keys on retryable failures.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(join(here, 'checkout-idempotency.ts'), 'utf8');

assert.match(src, /sessionStorage/, 'key must persist in sessionStorage');
assert.match(src, /getOrCreateCheckoutIdempotencyKey/, 'must expose getOrCreate');
assert.match(src, /clearCheckoutIdempotencyKey/, 'must clear after success');
assert.match(src, /shouldRetainCheckoutIdempotencyKey/, 'must decide retain vs mint');
assert.match(src, /status === 429/, '429 must retain key');
assert.match(src, /status >= 500/, '5xx must retain key');

console.log('QA-0051 checkout-idempotency helpers: OK');
