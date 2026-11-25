-- QA-0063: additive hot indexes for purge/catalogue paths.
-- For large production tables, prefer CREATE INDEX CONCURRENTLY outside a
-- Prisma transaction (see docs/MIGRATIONS.md). IF NOT EXISTS keeps re-runs safe.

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
