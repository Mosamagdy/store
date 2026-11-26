-- QA-0060: non-transactional GIN builds. Run AFTER `pg_trgm` exists
-- (migration 20261125150000_product_search_trgm).
--
-- psql "$DIRECT_URL" -v ON_ERROR_STOP=1 -f prisma/manual/product_search_trgm_concurrent.sql
--
-- Do NOT use `prisma db execute` or psql --single-transaction: CREATE INDEX
-- CONCURRENTLY cannot run inside a transaction block. Autocommit runs each
-- statement on its own. IF NOT EXISTS makes a re-run a catalog no-op.

CREATE INDEX CONCURRENTLY IF NOT EXISTS "Product_nameEn_trgm_idx"
  ON "Product" USING gin ("nameEn" gin_trgm_ops);

CREATE INDEX CONCURRENTLY IF NOT EXISTS "Product_nameAr_trgm_idx"
  ON "Product" USING gin ("nameAr" gin_trgm_ops);

CREATE INDEX CONCURRENTLY IF NOT EXISTS "Product_brand_trgm_idx"
  ON "Product" USING gin ("brand" gin_trgm_ops);

CREATE INDEX CONCURRENTLY IF NOT EXISTS "Product_sku_trgm_idx"
  ON "Product" USING gin ("sku" gin_trgm_ops);
