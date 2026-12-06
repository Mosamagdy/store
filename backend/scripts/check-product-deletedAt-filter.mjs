/**
 * QA-0064 / QA-0011: fail when a new product.find* / raw Product query lacks deletedAt.
 * Allowed exceptions are documented below.
 */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = join(process.cwd(), 'src');

/** Paths (posix-ish) that may intentionally include soft-deleted rows. */
const ALLOWLIST = [
  // Admin catalogue must see soft-deleted for restore / audit.
  'modules/products/admin-products.service.ts',
  // Soft-delete / purge path loads the row including deleted.
  'modules/products/admin-products.service.spec.ts',
  // Public mapper tests / fixtures.
  'modules/products/mappers/',
  // Migrations / seeds not under src normally.
];

const FIND_RE =
  /\.product\.(findUnique|findFirst|findMany|findUniqueOrThrow|findFirstOrThrow)\s*\(/g;
const RAW_PRODUCT_RE = /FROM\s+"Product"/gi;

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) {
      if (name === 'node_modules' || name === 'dist') continue;
      walk(p, out);
    } else if (/\.(ts|js)$/.test(name) && !name.endsWith('.d.ts')) {
      out.push(p);
    }
  }
  return out;
}

function isAllowlisted(rel) {
  const norm = rel.replace(/\\/g, '/');
  return ALLOWLIST.some((a) => norm.includes(a));
}

const offenders = [];
for (const file of walk(ROOT)) {
  const rel = relative(process.cwd(), file);
  if (isAllowlisted(rel)) continue;
  const src = readFileSync(file, 'utf8');
  if (!FIND_RE.test(src) && !RAW_PRODUCT_RE.test(src)) continue;
  FIND_RE.lastIndex = 0;
  RAW_PRODUCT_RE.lastIndex = 0;

  // Heuristic: file must mention deletedAt near product queries.
  if (!/deletedAt/.test(src) && !/whereActiveProduct/.test(src)) {
    offenders.push(rel);
  }
}

assert.deepEqual(
  offenders,
  [],
  `Product queries missing deletedAt filter:\n${offenders.join('\n')}`,
);
console.log('QA-0064 product deletedAt filter guard: OK');
