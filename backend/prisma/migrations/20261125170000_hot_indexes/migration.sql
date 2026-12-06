-- QA-0063: additive hot indexes for purge/catalogue paths.
-- Small/dev databases: this transactional CREATE INDEX IF NOT EXISTS is enough.
-- Large catalogues: run prisma/manual/hot_indexes_concurrent.sql FIRST (autocommit
-- CREATE INDEX CONCURRENTLY). IF NOT EXISTS then no-ops and does not ShareLock.
-- See docs/MIGRATIONS.md. Never DROP these indexes.

CREATE INDEX IF NOT EXISTS "AuthToken_expiresAt_idx"
  ON "AuthToken" ("expiresAt");

CREATE INDEX IF NOT EXISTS "Cart_expiresAt_idx"
  ON "Cart" ("expiresAt");

CREATE INDEX IF NOT EXISTS "Cart_updatedAt_idx"
  ON "Cart" ("updatedAt");

CREATE INDEX IF NOT EXISTS "Product_status_deletedAt_idx"
  ON "Product" ("status", "deletedAt");

CREATE INDEX IF NOT EXISTS "Product_soldCount_idx"
  ON "Product" ("soldCount");

CREATE INDEX IF NOT EXISTS "Product_updatedAt_idx"
  ON "Product" ("updatedAt");
