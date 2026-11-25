import { Prisma } from '@prisma/client';
import type { PrismaService } from '../../prisma/prisma.service.js';
import type { StockState } from './stock-state.util.js';

/**
 * SQL mirror of `computeStockState()`. Prisma cannot compare two columns, so a
 * derived stock state has to be resolved inside SQL before pagination — filtering
 * in memory afterwards makes `meta.total` describe the unfiltered table while the
 * page holds only the matching rows, and the alert list silently loses items.
 *
 * The rule lives in exactly two places and they must move together: this CASE and
 * `stock-state.util.ts`. They are asserted equivalent against every product row by
 * the inventory verification (`?state=` for all five values matches the SQL
 * classification, row for row, and `meta.total` equals the page size).
 */
const STOCK_STATE_SQL = Prisma.sql`CASE
  WHEN "status" IN ('DRAFT', 'ARCHIVED') THEN 'DRAFT'
  WHEN "availableStock" <= 0 THEN 'OUT'
  WHEN "availableStock" <= GREATEST(1, FLOOR("lowStockThreshold" / 2)) THEN 'CRITICAL'
  WHEN "availableStock" <= "lowStockThreshold" THEN 'LOW'
  ELSE 'SAFE'
END`;

type Reader = Prisma.TransactionClient | PrismaService;

async function idsMatching(
  client: Reader,
  condition: Prisma.Sql,
): Promise<string[]> {
  const rows = await client.$queryRaw<
    { id: string }[]
  >`SELECT id FROM "Product" WHERE "deletedAt" IS NULL AND (${condition})`;
  return rows.map((r) => r.id);
}

/** Ids of the products whose derived state is exactly `state`. */
export function productIdsWithState(
  client: Reader,
  state: StockState,
): Promise<string[]> {
  return idsMatching(client, Prisma.sql`${STOCK_STATE_SQL} = ${state}`);
}

/**
 * Ids of the products that are running low but not empty yet — LOW or CRITICAL,
 * each measured against its own `lowStockThreshold` rather than a constant.
 */
export function productIdsBelowOwnThreshold(client: Reader): Promise<string[]> {
  return idsMatching(
    client,
    Prisma.sql`"availableStock" > 0 AND "availableStock" <= "lowStockThreshold"`,
  );
}

/**
 * The same rule including the shelves that are already empty: every product at or
 * under its own threshold. The dashboard alerts need the empty ones too, so it
 * cannot reuse `productIdsBelowOwnThreshold` — and neither may it fall back to a
 * constant ceiling, which hides a bulk item whose threshold is higher than it.
 */
export function productIdsAtOrBelowOwnThreshold(
  client: Reader,
): Promise<string[]> {
  return idsMatching(
    client,
    Prisma.sql`"availableStock" <= "lowStockThreshold"`,
  );
}
