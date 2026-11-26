# Migrations ops notes

## Additive only

All Prisma SQL under `prisma/migrations/` must be additive (`CREATE` / `ADD COLUMN` /
`ADD VALUE`). Never `DROP` / `TRUNCATE` / rename columns from this pipeline.

## QA-0060 — GIN indexes are not built inside Prisma

Prisma wraps each migration in a transaction. `CREATE INDEX CONCURRENTLY` cannot
run inside a transaction, and a plain `CREATE INDEX` on `Product` takes a
ShareLock for the whole build.

`20261125150000_product_search_trgm` only runs `CREATE EXTENSION pg_trgm`.
The GIN indexes live in a **separate non-transactional file**:

`prisma/manual/product_search_trgm_concurrent.sql`

```bash
# autocommit — do not pass --single-transaction and do not use prisma db execute
psql "$DIRECT_URL" -v ON_ERROR_STOP=1 -f prisma/manual/product_search_trgm_concurrent.sql
```

Run that after migrate deploy (the extension must exist). Each statement is
`CREATE INDEX CONCURRENTLY IF NOT EXISTS`. Re-runs are safe.

If a database already applied an older copy of `20261125150000_product_search_trgm`
that built the GIN indexes inside the transaction, `prisma migrate deploy` will
report a checksum mismatch. The indexes are the same ones the manual file
creates; do not drop them. Reset only a disposable dev database, or update that
environment's `_prisma_migrations.checksum` to the new file after confirming the
four `*_trgm_idx` indexes exist.

## QA-0063 — Hot indexes

Transactional migration `20261125170000_hot_indexes` adds:

| Index | Columns |
| --- | --- |
| `AuthToken_expiresAt_idx` | `AuthToken.expiresAt` |
| `Cart_expiresAt_idx` | `Cart.expiresAt` |
| `Cart_updatedAt_idx` | `Cart.updatedAt` |
| `Product_status_deletedAt_idx` | `Product (status, deletedAt)` |
| `Product_soldCount_idx` | `Product.soldCount` |
| `Product_updatedAt_idx` | `Product.updatedAt` |

On a large database, build them without blocking writes **before** migrate:

```bash
psql "$DIRECT_URL" -v ON_ERROR_STOP=1 -f prisma/manual/hot_indexes_concurrent.sql
npx prisma migrate deploy
```

`IF NOT EXISTS` then skips the transactional build.

## QA-0023 — Order number sequence after restore

`CREATE SEQUENCE IF NOT EXISTS` does not move `START` when the sequence already
exists. After a logical restore/clone the sequence can sit behind
`MAX(EX-#####)` and the next insert collides.

Migration `20261125171000_order_number_seq_setval` always `setval`s from that max
(`is_called = true`, so the next `nextval` is `max + 1`).

Manual repair (autocommit):

```sql
SELECT setval(
  'order_number_seq',
  GREATEST(
    (
      SELECT COALESCE(
        MAX(
          CASE
            WHEN "orderNumber" ~ '^EX-[0-9]+'
            THEN NULLIF(regexp_replace("orderNumber", '^EX-([0-9]+).*$', '\1'), '')::bigint
          END
        ),
        0
      )
      FROM "Order"
    ),
    1
  ),
  true
);
```

`OrderNumberSequenceService` repeats the check at process start: the next value
to be issued (`last_value + 1` when `is_called`, otherwise `last_value`) must be
**greater than** the max existing sequence. A sequence whose `last_value` equals
the max but has not been called yet is rewound forward with `setval`. Failures
are logged and do not block boot.
