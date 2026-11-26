-- Trigram search extension (additive).
-- QA-0060: GIN indexes are NOT built here. Prisma wraps this file in a
-- transaction, and CREATE INDEX (without CONCURRENTLY) takes a ShareLock that
-- blocks writes on a large Product table.
-- After migrate, apply prisma/manual/product_search_trgm_concurrent.sql with
-- psql autocommit (see docs/MIGRATIONS.md). Do not wrap that file in BEGIN.

CREATE EXTENSION IF NOT EXISTS pg_trgm;
