import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

function readRaw(relativePath: string): string {
  return readFileSync(resolve(process.cwd(), relativePath), 'utf8');
}

/** Ignore `--` comments so runbook prose can mention CREATE INDEX / DROP. */
function read(relativePath: string): string {
  return readRaw(relativePath).replace(/--.*$/gm, '');
}

const HOT_INDEXES = [
  'AuthToken_expiresAt_idx',
  'Cart_expiresAt_idx',
  'Cart_updatedAt_idx',
  'Product_status_deletedAt_idx',
  'Product_soldCount_idx',
  'Product_updatedAt_idx',
];

describe('migration safety (QA-0060 / QA-0063 / QA-0023)', () => {
  it('does not create blocking GIN indexes inside the Prisma transaction', () => {
    const sql = read('prisma/migrations/20261125150000_product_search_trgm/migration.sql');
    expect(sql).toMatch(/CREATE EXTENSION IF NOT EXISTS pg_trgm/i);
    expect(sql).not.toMatch(/CREATE INDEX/i);
    expect(sql).not.toMatch(/gin_trgm_ops/);
    expect(readRaw('prisma/migrations/20261125150000_product_search_trgm/migration.sql')).toMatch(
      /product_search_trgm_concurrent\.sql/,
    );
  });

  it('documents CREATE INDEX CONCURRENTLY for trigram indexes outside a transaction', () => {
    const sql = read('prisma/manual/product_search_trgm_concurrent.sql');
    expect(sql).not.toMatch(/\bBEGIN\b/);
    expect(sql).not.toMatch(/\bCOMMIT\b/);
    for (const column of ['nameEn', 'nameAr', 'brand', 'sku']) {
      expect(sql).toMatch(
        new RegExp(
          `CREATE INDEX CONCURRENTLY IF NOT EXISTS "Product_${column}_trgm_idx"[\\s\\S]*gin_trgm_ops`,
        ),
      );
    }
  });

  it('adds the hot indexes in an additive migration and a concurrent runbook file', () => {
    const transactional = read('prisma/migrations/20261125170000_hot_indexes/migration.sql');
    const concurrent = read('prisma/manual/hot_indexes_concurrent.sql');
    expect(transactional).not.toMatch(/\bDROP\b/i);
    expect(concurrent).not.toMatch(/\bBEGIN\b/);
    for (const name of HOT_INDEXES) {
      expect(transactional).toContain(`"${name}"`);
      expect(concurrent).toMatch(
        new RegExp(`CREATE INDEX CONCURRENTLY IF NOT EXISTS "${name}"`),
      );
    }
    expect(transactional).toMatch(/"status", "deletedAt"/);
    expect(concurrent).toMatch(/"status", "deletedAt"/);
  });

  it('reseeds order_number_seq with setval instead of relying on START WITH', () => {
    const sql = read('prisma/migrations/20261125171000_order_number_seq_setval/migration.sql');
    expect(sql).toMatch(/setval\('order_number_seq'/);
    expect(sql).toMatch(/GREATEST\(max_n, 1\)/);
    expect(sql).not.toMatch(/\bDROP\b/i);
  });
});