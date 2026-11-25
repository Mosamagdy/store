# Seed Data

`npm run seed` (from `backend/`) compiles `prisma/seed/**` to `dist-seed/`
(git-ignored) and runs `node dist-seed/seed.js`.

ts-node is deliberately not used: its ESM loader hits
`ERR_REQUIRE_CYCLE_MODULE` on Node 22 in this environment, while
`tsc && node` is deterministic.

## Run order (`seed.ts`)

| Step | File                       | Writes                                                |
| ---- | -------------------------- | ----------------------------------------------------- |
| 1    | `categories.seed.ts`       | 5 categories                                          |
| 2    | `products.seed.ts`         | 5 products (one per category)                         |
| 3    | `discounts-offers.seed.ts` | 1 discount, 1 GIFT offer, 1 BUNDLE_PRICE offer        |
| 4    | `coupons.seed.ts`          | `WELCOME10`, `EXIR50`, `FREESHIP`                     |
| 5    | `shipping-zones.seed.ts`   | the 27 Egyptian governorates                          |
| 6    | `settings.seed.ts`         | default settings (keys mirror `settings.keys.ts`)     |
| 7    | `admin.seed.ts`            | one admin, only from `ADMIN_EMAIL` / `ADMIN_PASSWORD` |
| 8    | `demo-orders.seed.ts`      | **no-op** (see below)                                 |

## Idempotency & safety contract

Every write goes through `createIfMissing` in `seed-utils.ts`:

- row absent -> insert
- row present -> **skip**

There is no `deleteMany`, no `truncate`, and no update path anywhere in the
seed. The seeded tables have no column that could mark row ownership, so the
conservative rule is: whatever exists is left alone. Consequences:

- re-running the seed is safe, and
- admin edits (prices, stock, zone costs, setting values, coupon limits) are
  never reverted by a re-seed,
- but to change seed-provided content you must edit it through the admin API
  (or delete the specific row yourself, deliberately).

The admin step additionally refuses to run when `ADMIN_PASSWORD` is shorter
than 12 characters, and never touches an existing account with that email —
so a re-seed cannot overwrite a rotated password.

Settings are written as **raw JSON values**, not `JSON.stringify`-ed strings:
`SettingsService.boolean()` evaluates `Boolean(row.value)`, so a stored
`"false"` string would wrongly read as `true` (maintenance mode on).

## What is NOT seeded

**No demo orders.** An order row is not a standalone record: it implies a
stock reservation (`StockReservationService`), an append-only ledger entry, a
coupon redemption, status history, and audit rows. Inserting one with
`prisma.order.create` would violate the project's core invariants (never
change stock or order status outside their owning services) and produce data
that looks valid but is not reconcilable. Demo orders must come from the real
flow: `POST /api/v1/checkout` (guest or authenticated, COD or ONLINE). The
Phase 10 e2e factories are the intended place for a service-level order
creator.

## Placeholder status of the 5 products

`PROJECT_STRUCTURE.md` specifies "5 products from design", but the design
brief (real names, prices, images, specs) was **not** part of the repository
or the provided documents. `products.seed.ts` therefore contains clearly
marked design-time placeholders with realistic EGP piastres pricing. They are
structurally correct (sku/slug uniqueness, category link, `LIVE` status,
initial stock) and safe to replace: edit the `PRODUCTS` constant before the
first run. **No seed has been executed against any database** — the
`DATABASE_URL` in `.env` is still a placeholder and the target was never
verified, which must happen before the first run.

## Before running

1. Confirm `DATABASE_URL` / `DIRECT_URL` point at the database you intend to
   write to (never a production database by accident).
2. Confirm the schema is applied (`prisma migrate status` / your chosen
   workflow). This project deliberately does not run `db push` automatically.
3. Optionally set `ADMIN_EMAIL` and a strong `ADMIN_PASSWORD`.
