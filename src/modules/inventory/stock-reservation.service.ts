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

  /** Move available -> reserved at checkout start. Rolls back the whole tx on shortage. */
  async reserve(tx: Prisma.TransactionClient, lines: StockLine[], ctx: ReserveContext = {}): Promise<void> {
    for (const line of lines) {
      const affected = await tx.$executeRaw`
        UPDATE "Product"
        SET "availableStock" = "availableStock" - ${line.quantity},
            "reservedStock"  = "reservedStock"  + ${line.quantity}
        WHERE "id" = ${line.productId}::uuid
          AND "status" = 'LIVE'
          AND "availableStock" >= ${line.quantity}
      `;
      if (affected === 0) await this.failOrThrow(tx, line);
      await this.writeLedger(tx, line, StockChangeType.RESERVE, -line.quantity, ctx.reasonCode ?? ReasonCodes.CHECKOUT_RESERVE, ctx);
    }
  }

  /** Return reserved -> available (order cancelled / expired). */
  async release(tx: Prisma.TransactionClient, lines: StockLine[], ctx: ReserveContext = {}): Promise<void> {
    for (const line of lines) {
      const affected = await tx.$executeRaw`
        UPDATE "Product"
        SET "availableStock" = "availableStock" + ${line.quantity},
            "reservedStock"  = "reservedStock"  - ${line.quantity}
        WHERE "id" = ${line.productId}::uuid
          AND "reservedStock" >= ${line.quantity}
      `;
      if (affected === 0) {
        throw new InsufficientStockException(line.name ?? line.productId, line.quantity, 0);
      }
      await this.writeLedger(tx, line, StockChangeType.RELEASE, line.quantity, ctx.reasonCode ?? ReasonCodes.CHECKOUT_RELEASE, ctx);
    }
  }

  /** Finalize: reserved -> sold (decrement reserved + total). Called when an order ships/pays. */
  async dispatch(tx: Prisma.TransactionClient, lines: StockLine[], ctx: ReserveContext = {}): Promise<void> {
    for (const line of lines) {
      const affected = await tx.$executeRaw`
        UPDATE "Product"
        SET "reservedStock" = "reservedStock" - ${line.quantity},
            "totalStock"    = "totalStock"    - ${line.quantity},
            "soldCount"     = "soldCount"     + ${line.quantity}
        WHERE "id" = ${line.productId}::uuid
          AND "reservedStock" >= ${line.quantity}
      `;
      if (affected === 0) {
        throw new InsufficientStockException(line.name ?? line.productId, line.quantity, 0);
      }
      await this.writeLedger(tx, line, StockChangeType.DISPATCH, 0, ReasonCodes.ORDER_DISPATCH, ctx);
    }
  }

  /** Put sold units back on the shelf (return/refund before restock inspection). */
  async returnToStock(tx: Prisma.TransactionClient, lines: StockLine[], ctx: ReserveContext = {}): Promise<void> {
    for (const line of lines) {
      const affected = await tx.$executeRaw`
        UPDATE "Product"
        SET "availableStock" = "availableStock" + ${line.quantity},
            "totalStock"     = "totalStock"     + ${line.quantity},
            "soldCount"      = "soldCount"      - ${line.quantity}
        WHERE "id" = ${line.productId}::uuid
      `;
      if (affected === 0) {
        throw new InsufficientStockException(line.name ?? line.productId, line.quantity, 0);
      }
      await this.writeLedger(tx, line, StockChangeType.RETURN, line.quantity, ReasonCodes.ORDER_RETURN, ctx);
    }
  }

  /**
   * Read current available stock for a batch (used by pricing to cap gift
   * quantities and detect stock changes between preview and place).
   */
  async availableMap(tx: Prisma.TransactionClient, productIds: string[]): Promise<Map<string, number>> {
    if (productIds.length === 0) return new Map();
    const rows = await tx.product.findMany({
      where: { id: { in: productIds } },
      select: { id: true, availableStock: true },
    });
    return new Map(rows.map((r) => [r.id, r.availableStock]));
  }

  private async failOrThrow(tx: Prisma.TransactionClient, line: StockLine): Promise<never> {
    const product = await tx.product.findUnique({
      where: { id: line.productId },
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
  ): Promise<void> {
    const product = await tx.product.findUnique({
      where: { id: line.productId },
      select: { availableStock: true },
    });
    await this.ledger.record(tx, {
      productId: line.productId,
      type,
      quantityDelta,
      reasonCode,
      stockAfter: product?.availableStock ?? 0,
      orderId: ctx.orderId ?? null,
      userId: ctx.userId ?? null,
      refType: ctx.orderId ? 'Order' : 'System',
      refId: ctx.orderId,
    });
  }
}
