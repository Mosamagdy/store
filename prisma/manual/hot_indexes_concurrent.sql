-- QA-0063: non-transactional builds for purge/catalogue indexes.
-- On a large database, run this BEFORE `prisma migrate deploy` so the
-- transactional migration's CREATE INDEX IF NOT EXISTS becomes a no-op and
-- does not take a ShareLock.
--
-- psql "$DIRECT_URL" -v ON_ERROR_STOP=1 -f prisma/manual/hot_indexes_concurrent.sql
--
-- Autocommit only (no BEGIN / no --single-transaction).

CREATE INDEX CONCURRENTLY IF NOT EXISTS "AuthToken_expiresAt_idx"
  ON "AuthToken" ("expiresAt");

CREATE INDEX CONCURRENTLY IF NOT EXISTS "Cart_expiresAt_idx"
  ON "Cart" ("expiresAt");

CREATE INDEX CONCURRENTLY IF NOT EXISTS "Cart_updatedAt_idx"
  ON "Cart" ("updatedAt");

CREATE INDEX CONCURRENTLY IF NOT EXISTS "Product_status_deletedAt_idx"
  ON "Product" ("status", "deletedAt");

CREATE INDEX CONCURRENTLY IF NOT EXISTS "Product_soldCount_idx"
  ON "Product" ("soldCount");

CREATE INDEX CONCURRENTLY IF NOT EXISTS "Product_updatedAt_idx"
  ON "Product" ("updatedAt");
