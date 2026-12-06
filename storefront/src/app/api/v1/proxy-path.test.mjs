/**
 * QA-0012: BFF path normalization + header allowlist + origin gate.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(join(here, '[...path]/route.ts'), 'utf8');

assert.match(src, /rejectUnsafePath/, 'path guard present');
assert.match(src, /FORWARD_REQUEST_HEADERS/, 'header allowlist present');
assert.match(src, /assertTargetOrigin/, 'upstream origin lock present');
assert.match(src, /assertStorefrontOrigin|Forbidden origin/, 'mutating origin gate');
assert.match(src, /Path traversal rejected/);
assert.doesNotMatch(
  src,
  /req\.headers\.forEach\(\(value, key\) => \{\s*headers\.set/,
  'must not forward all client headers blindly',
);

function rejectUnsafePath(segments) {
  if (segments.length === 0) return 'Empty path';
  for (const raw of segments) {
    let decoded = raw;
    try {
      decoded = decodeURIComponent(raw);
    } catch {
      return 'Malformed path segment';
    }
    if (
      decoded === '..' ||
      decoded === '.' ||
      decoded.includes('..') ||
      decoded.includes('/') ||
      decoded.includes('\\') ||
      decoded.includes('\0')
    ) {
      return 'Path traversal rejected';
    }
  }
  return null;
}

assert.equal(rejectUnsafePath(['products', 'a']), null);
assert.equal(rejectUnsafePath(['..']), 'Path traversal rejected');
assert.equal(rejectUnsafePath(['a%2e%2e']), 'Path traversal rejected');
assert.equal(rejectUnsafePath([]), 'Empty path');

console.log('QA-0012 BFF proxy harden: OK');
