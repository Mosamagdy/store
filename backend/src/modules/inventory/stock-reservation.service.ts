import { Injectable } from '@nestjs/common';
import { Prisma, StockChangeType } from '@prisma/client';
import { InsufficientStockException } from '../../common/exceptions/insufficient-stock.exception.js';
import { ReasonCodes, type ReasonCode } from './constants/reason-codes.js';
import { StockLedgerService } from './stock-ledger.service.js';

/** A product/quantity pair that a caller wants to move through the stock lifecycle. */
export interface StockLine {
  productId: string;
  quantity: number;
  /** Optional name used only for error messages. */
  name?: string;
}

export interface ReserveContext {
  orderId?: string;
  userId?: string;
  reasonCode?: ReasonCode;
  /** When true the movement represents a free gift line (GIFT offers). */
  isGift?: boolean;
}

/**
 * The ONLY component allowed to change a product's stock counters. Every method
 * takes the caller's active transaction and uses a conditional UPDATE so stock
 * can never go negative under concurrent checkouts (the write simply matches 0
 * rows and we then raise InsufficientStock). Every mutation appends a ledger row.
 *
 * Column semantics:
 *   totalStock     — physical units on hand
 *   availableStock — sellable now (total - reserved)
 *   reservedStock  — held by open, unpaid orders
 */
@Injectable()
export class StockReservationService {
  constructor(private readonly ledger: StockLedgerService) {}

  /**
   * Merge duplicate productIds and sort by id so concurrent checkouts lock rows
   * in a stable order (avoids deadlocks).
   */
  normalizeLines(lines: StockLine[]): StockLine[] {
    const merged = new Map<string, StockLine>();
    for (const line of lines) {
      if (!line.productId || line.quantity <= 0) continue;
      const prev = merged.get(line.productId);
      if (prev) {
        prev.quantity += line.quantity;
        prev.name = prev.name ?? line.name;
      } else {
        merged.set(line.productId, { ...line });
      }
    }
    return [...merged.values()].sort((a, b) =>
      a.productId.localeCompare(b.productId),
    );
  }

  /**
   * Admin/inventory adjust: availableStock += delta, totalStock += delta, with
   * a conditional UPDATE so stock never goes negative under concurrency.
   */
  async adjust(
    tx: Prisma.TransactionClient,
    productId: string,
    delta: number,
    ctx: ReserveContext & { reasonCode: ReasonCode } = {
      reasonCode: ReasonCodes.ADMIN_ADJUST_IN,
    },
  ): Promise<{ availableStock: number }> {
    if (delta === 0) {
      const row = await tx.product.findFirst({
        where: { id: productId, deletedAt: null },
        select: { availableStock: true },
      });
      if (!row) throw new InsufficientStockException(productId, 0, 0);
      return row;
    }
    const rows = await tx.$queryRaw<{ availableStock: number }[]>`
      UPDATE "Product"
      SET "availableStock" = "availableStock" + ${delta},
          "totalStock"     = "totalStock"     + ${delta},
          "updatedAt"      = now()
      WHERE "id" = ${productId}::uuid
        AND "deletedAt" IS NULL
        AND "availableStock" + ${delta} >= 0
        AND "totalStock" + ${delta} >= 0
      RETURNING "availableStock"
    `;
    if (rows.length === 0) {
      throw new InsufficientStockException(productId, Math.abs(delta), 0);
    }
    const availableStock = rows[0]!.availableStock;
    await this.ledger.record(tx, {
      productId,
      type: StockChangeType.ADJUST,
      quantityDelta: delta,
      reasonCode: ctx.reasonCode,
      stockAfter: availableStock,
      orderId: ctx.orderId ?? null,
      userId: ctx.userId ?? null,
      refType: ctx.orderId ? 'Order' : 'Admin',
      refId: ctx.orderId ?? ctx.userId,
    });
    return { availableStock };
  }

  /** Move available -> reserved at checkout start. Rolls back the whole tx on shortage. */
  async reserve(tx: Prisma.TransactionClient, lines: StockLine[], ctx: ReserveContext = {}): Promise<void> {
    for (const line of this.normalizeLines(lines)) {
      const rows = await tx.$queryRaw<{ availableStock: number }[]>`
        UPDATE "Product"
        SET "availableStock" = "availableStock" - ${line.quantity},
            "reservedStock"  = "reservedStock"  + ${line.quantity},
            "updatedAt"      = now()
        WHERE "id" = ${line.productId}::uuid
          AND "status" = 'LIVE'
          AND "deletedAt" IS NULL
          AND "availableStock" >= ${line.quantity}
        RETURNING "availableStock"
      `;
      if (rows.length === 0) await this.failOrThrow(tx, line);
      await this.writeLedger(
        tx,
        line,
        StockChangeType.RESERVE,
        -line.quantity,
        ctx.reasonCode ?? ReasonCodes.CHECKOUT_RESERVE,
        ctx,
        rows[0]!.availableStock,
      );
    }
  }

  /** Return reserved -> available (order cancelled / expired). */
  async release(tx: Prisma.TransactionClient, lines: StockLine[], ctx: ReserveContext = {}): Promise<void> {
    for (const line of this.normalizeLines(lines)) {
      const rows = await tx.$queryRaw<{ availableStock: number }[]>`
        UPDATE "Product"
        SET "availableStock" = "availableStock" + ${line.quantity},
            "reservedStock"  = "reservedStock"  - ${line.quantity},
            "updatedAt"      = now()
        WHERE "id" = ${line.productId}::uuid
          AND "reservedStock" >= ${line.quantity}
        RETURNING "availableStock"
      `;
      if (rows.length === 0) {
        throw new InsufficientStockException(line.name ?? line.productId, line.quantity, 0);
      }
      await this.writeLedger(
        tx,
        line,
        StockChangeType.RELEASE,
        line.quantity,
        ctx.reasonCode ?? ReasonCodes.CHECKOUT_RELEASE,
        ctx,
        rows[0]!.availableStock,
      );
    }
  }

  /** Finalize: reserved -> sold (decrement reserved + total). Called when an order ships/pays. */
  async dispatch(tx: Prisma.TransactionClient, lines: StockLine[], ctx: ReserveContext = {}): Promise<void> {
    for (const line of this.normalizeLines(lines)) {
      const rows = await tx.$queryRaw<{ availableStock: number }[]>`
        UPDATE "Product"
        SET "reservedStock" = "reservedStock" - ${line.quantity},
            "totalStock"    = "totalStock"    - ${line.quantity},
            "soldCount"     = "soldCount"     + ${line.quantity},
            "updatedAt"     = now()
        WHERE "id" = ${line.productId}::uuid
          AND "reservedStock" >= ${line.quantity}
        RETURNING "availableStock"
      `;
      if (rows.length === 0) {
        throw new InsufficientStockException(line.name ?? line.productId, line.quantity, 0);
      }
      await this.writeLedger(
        tx,
        line,
        StockChangeType.DISPATCH,
        0,
        ReasonCodes.ORDER_DISPATCH,
        ctx,
        rows[0]!.availableStock,
      );
    }
  }

  /** Put sold units back on the shelf (return/refund before restock inspection). */
  async returnToStock(tx: Prisma.TransactionClient, lines: StockLine[], ctx: ReserveContext = {}): Promise<void> {
    for (const line of this.normalizeLines(lines)) {
      const rows = await tx.$queryRaw<{ availableStock: number }[]>`
        UPDATE "Product"
        SET "availableStock" = "availableStock" + ${line.quantity},
            "totalStock"     = "totalStock"     + ${line.quantity},
            "soldCount"      = "soldCount"      - ${line.quantity},
            "updatedAt"      = now()
        WHERE "id" = ${line.productId}::uuid
          AND "soldCount" >= ${line.quantity}
        RETURNING "availableStock"
      `;
      if (rows.length === 0) {
        throw new InsufficientStockException(line.name ?? line.productId, line.quantity, 0);
      }
      await this.writeLedger(
        tx,
        line,
        StockChangeType.RETURN,
        line.quantity,
        ReasonCodes.ORDER_RETURN,
        ctx,
        rows[0]!.availableStock,
      );
    }
  }

  /**
   * Read current available stock for a batch (used by pricing to cap gift
   * quantities and detect stock changes between preview and place).
   */
  async availableMap(tx: Prisma.TransactionClient, productIds: string[]): Promise<Map<string, number>> {
    if (productIds.length === 0) return new Map();
    const rows = await tx.product.findMany({
      where: { id: { in: productIds }, deletedAt: null },
      select: { id: true, availableStock: true },
    });
    return new Map(rows.map((r) => [r.id, r.availableStock]));
  }

  private async failOrThrow(tx: Prisma.TransactionClient, line: StockLine): Promise<never> {
    const product = await tx.product.findFirst({
      where: { id: line.productId, deletedAt: null },
      select: { nameEn: true, availableStock: true, status: true },
    });
    throw new InsufficientStockException(
      product?.nameEn ?? line.name ?? line.productId,
      line.quantity,
      product?.availableStock ?? 0,
    );
  }

  private async writeLedger(
    tx: Prisma.TransactionClient,
    line: StockLine,
    type: StockChangeType,
    quantityDelta: number,
    reasonCode: ReasonCode,
    ctx: ReserveContext,
    stockAfter: number,
  ): Promise<void> {
    await this.ledger.record(tx, {
      productId: line.productId,
      type,
      quantityDelta,
      reasonCode,
      stockAfter,
      orderId: ctx.orderId ?? null,
      userId: ctx.userId ?? null,
      refType: ctx.orderId ? 'Order' : 'System',
      refId: ctx.orderId,
    });
  }
}
