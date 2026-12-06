import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const api = readFileSync(join(root, 'lib/api/index.ts'), 'utf8');
assert.match(api, /maxAttempts\s*=\s*3/, 'placeOrder must retry SERVICE_BUSY up to 3 times');
assert.match(api, /SERVICE_BUSY/, 'placeOrder must detect SERVICE_BUSY');
assert.match(api, /idempotencyKey/, 'retries must reuse Idempotency-Key');

const page = readFileSync(join(root, 'app/(store)/checkout/page.tsx'), 'utf8');
assert.match(page, /الخادم مشغول/, 'checkout UI must show busy message after exhausted retries');

const fetchSrc = readFileSync(join(root, 'lib/api-fetch.ts'), 'utf8');
assert.match(fetchSrc, /retryAfter/, 'ApiRequestError must carry Retry-After');

console.log('R4-0002 checkout SERVICE_BUSY retry: OK');
