# Migrations ops notes

## Additive only

All Prisma SQL under `prisma/migrations/` must be additive (`CREATE` / `ADD COLUMN` /
`ADD VALUE`). Never `DROP` / `TRUNCATE` from this pipeline.

## QA-0060 — GIN / hot indexes and `CONCURRENTLY`

Prisma wraps each migration in a transaction. `CREATE INDEX CONCURRENTLY` **cannot**
run inside a transaction, so catalogue GIN indexes in
`20261125150000_product_search_trgm` and hot indexes in `20261125170000_hot_indexes`
use plain `CREATE INDEX IF NOT EXISTS`.

**On large production catalogues**, before or after migrate deploy, create/rebuild
indexes without blocking writes:

```sql
CREATE INDEX CONCURRENTLY IF NOT EXISTS "Product_nameEn_trgm_idx"
  ON "Product" USING gin ("nameEn" gin_trgm_ops);
-- repeat for nameAr, brand, sku and for hot btree indexes in 20261125170000_*
```

Run each statement outside a multi-statement transaction (psql autocommit).

## QA-0023 — Order number sequence after restore

Migration `20261125171000_order_number_seq_setval` always `setval`s
`order_number_seq` from `MAX(EX-#####)`. After a logical restore/clone, either
re-run that migration SQL or rely on the boot-time check in
`OrderNumberSequenceService` (logs + corrects when sequence is behind).
