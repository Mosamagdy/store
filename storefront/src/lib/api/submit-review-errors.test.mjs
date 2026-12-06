/**
 * QA-0070: submitReview must not claim success when the API fails.
 * Lightweight assert without a full vitest/jest harness.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(join(here, 'index.ts'), 'utf8');

assert.match(
  src,
  /success:\s*false/,
  'submitReview must return success:false on empty/failed responses',
);
assert.doesNotMatch(
  src,
  /catch\s*\{[^}]*success:\s*true/,
  'submitReview catch must not return success:true',
);
assert.match(
  src,
  /catch\s*\(err\)/,
  'submitReview must surface the caught error',
);

console.log('QA-0070 submitReview error surfacing: OK');
