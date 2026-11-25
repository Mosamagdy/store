import { Prisma } from '@prisma/client';
import type { PrismaService } from '../../prisma/prisma.service.js';

/**
 * Newest ledger row per product, resolved in one round trip.
 *
 * Shared by the inventory table and the admin catalogue table because both show
 * an "آخر حركة" column. Doing it per row would be an N+1 over the page, and
 * `SELECT DISTINCT ON` needs exactly the `(productId, createdAt)` ordering the
 * ledger index already provides.
 */
export interface StockLastMovement {
  at: string;
  reasonCode: string;
  quantityDelta: number;
  stockAfter: number;
}

type Reader = Prisma.TransactionClient | PrismaService;

export async function lastMovementsByProduct(
  client: Reader,
  productIds: string[],
): Promise<Map<string, StockLastMovement>> {
  if (productIds.length === 0) return new Map();

  // `= ANY(ARRAY[...]::uuid[])`, not `IN`: Prisma binds these as `text`, and
  // comparing text to a uuid column fails with Postgres 42883.
  const rows = await client.$queryRaw<
    {
      productId: string;
      createdAt: Date;
      reasonCode: string;
      quantityDelta: number;
      stockAfter: number;
    }[]
  >`
    SELECT DISTINCT ON ("productId")
      "productId", "createdAt", "reasonCode", "quantityDelta", "stockAfter"
    FROM "StockMovement"
    WHERE "productId" = ANY(ARRAY[${Prisma.join(productIds)}]::uuid[])
    ORDER BY "productId", "createdAt" DESC
  `;

  return new Map(
    rows.map((r) => [
      r.productId,
      {
        at: r.createdAt.toISOString(),
        reasonCode: r.reasonCode,
        quantityDelta: r.quantityDelta,
        stockAfter: r.stockAfter,
      },
    ]),
  );
}
