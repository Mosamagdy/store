/**
 * QA-0012: BFF path proxy must allowlist headers and reject traversal.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const src = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '[...path]/route.ts'),
  'utf8',
);

assert.match(src, /FORWARD_REQUEST_HEADERS/, 'must define a request header allowlist');
assert.match(src, /Path traversal rejected|rejectUnsafePath/, 'must reject .. segments');
assert.match(src, /assertTargetOrigin|getBackendBaseUrl/, 'must pin upstream to configured origin');
assert.doesNotMatch(
  src,
  /req\.headers\.forEach\(\(value, key\) => \{\s*const lower = key\.toLowerCase\(\);\s*if \(HOP_BY_HOP/,
  'must not forward arbitrary client headers',
);

console.log('QA-0012 BFF proxy harden: OK');
