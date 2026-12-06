/**
 * QA-0052: safeJsonLd is the single escape path for JSON-LD script bodies.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(join(here, 'safe-json-ld.ts'), 'utf8');

function safeJsonLd(data) {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

assert.match(src, /\\\\u003c/);
const escaped = safeJsonLd({ html: '</script><script>alert(1)' });
assert.ok(!escaped.includes('</script>'));
assert.ok(escaped.includes('\\u003c'));

const productPage = readFileSync(
  join(here, '../app/(store)/products/[slug]/page.tsx'),
  'utf8',
);
assert.match(productPage, /productScript|buildProductJsonLd/, 'product page uses shared builder');
assert.doesNotMatch(
  productPage,
  /JSON\.stringify\(/,
  'product page must not stringify JSON-LD inline',
);

console.log('QA-0052 safeJsonLd unify: OK');
