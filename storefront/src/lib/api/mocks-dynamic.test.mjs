/**
 * QA-0075: mock catalogue must not be a static import in the API module.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const apiSrc = readFileSync(join(here, 'index.ts'), 'utf8');
const mediaSrc = readFileSync(join(here, '../media-url.ts'), 'utf8');
const mapperSrc = readFileSync(join(here, '../mappers/product.ts'), 'utf8');
const utilsSrc = readFileSync(join(here, '../utils/index.ts'), 'utf8');

assert.doesNotMatch(
  apiSrc,
  /import\s*\{[^}]*PRODUCTS[^}]*\}\s*from\s*['"]@\/lib\/mock-data['"]/,
  'api/index must not statically import PRODUCTS from mock-data',
);
assert.match(apiSrc, /import\('@\/lib\/mock-data'\)/, 'api/index must dynamic-import mock-data');
assert.match(apiSrc, /loadMockData/, 'loadMockData helper required');

assert.match(mediaSrc, /@\/lib\/local-assets/, 'media-url uses local-assets, not mock-data');
assert.doesNotMatch(mediaSrc, /mock-data/);
assert.match(mapperSrc, /@\/lib\/local-assets/);
assert.doesNotMatch(mapperSrc, /mock-data/);
assert.match(utilsSrc, /@\/lib\/local-assets/);
assert.doesNotMatch(utilsSrc, /mock-data/);

console.log('QA-0075 mocks out of prod static graph: OK');
