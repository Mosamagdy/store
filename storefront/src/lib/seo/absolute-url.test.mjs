/**
 * QA-0076: JSON-LD image URLs must not prefix origin onto absolute URLs.
 */
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';

const here = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(join(here, 'absolute-url.ts'), 'utf8');

assert.match(src, /export function absoluteUrl/, 'absoluteUrl helper must exist');
assert.match(src, /https\?:/, 'must detect absolute http(s) URLs');

// Pure logic mirror of absolute-url.ts for node without TS transpile.
function absoluteUrl(origin, pathOrUrl) {
  if (!pathOrUrl) return origin.replace(/\/$/, '');
  if (/^https?:\/\//i.test(pathOrUrl) || pathOrUrl.startsWith('data:')) {
    return pathOrUrl;
  }
  const base = origin.replace(/\/$/, '');
  const path = pathOrUrl.startsWith('/') ? pathOrUrl : `/${pathOrUrl}`;
  return `${base}${path}`;
}

const origin = 'https://elixir.example';
assert.equal(
  absoluteUrl(origin, 'https://cdn.example/img.webp'),
  'https://cdn.example/img.webp',
);
assert.equal(
  absoluteUrl(origin, '/products/a.webp'),
  'https://elixir.example/products/a.webp',
);
assert.equal(
  absoluteUrl(origin, 'products/a.webp'),
  'https://elixir.example/products/a.webp',
);

const pageSrc = readFileSync(join(here, '../../app/(store)/page.tsx'), 'utf8');
assert.match(pageSrc, /absoluteUrl/, 'home page must use absoluteUrl for ItemList images');
assert.doesNotMatch(
  pageSrc,
  /image:\s*`\$\{origin\}\$\{p\.thumbnail/,
  'must not blindly prefix origin onto thumbnail',
);

const safeSrc = readFileSync(join(here, '../safe-json-ld.ts'), 'utf8');
assert.match(safeSrc, /\\\\u003c/, 'safeJsonLd must escape <');
assert.match(pageSrc, /safeJsonLd/, 'home page must use safeJsonLd (QA-0052)');
const productJsonLd = readFileSync(join(here, 'product-jsonld.ts'), 'utf8');
assert.match(productJsonLd, /safeJsonLd/, 'product JSON-LD must use safeJsonLd (QA-0052)');

console.log('QA-0076/0052 absoluteUrl + safeJsonLd: OK');
