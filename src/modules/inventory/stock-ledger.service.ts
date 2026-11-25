import { Injectable } from '@nestjs/common';
import { Prisma, StockChangeType } from '@prisma/client';
import type { ReasonCode } from './constants/reason-codes.js';

export interface LedgerEntry {
  productId: string;
  type: StockChangeType;
  /** Delta applied to availableStock (negative for reserve/dispatch, positive for release/return/adjust-in). */
  quantityDelta: number;
  reasonCode: ReasonCode;
  stockAfter: number;
  orderId?: string | null;
  userId?: string | null;
  refType?: string;
  refId?: string;
  meta?: Record<string, unknown>;
}

/**
 * The ONLY writer to the append-only StockMovement ledger. Callers pass their
 * active transaction so a ledger row is committed atomically with the stock
 * mutation it describes.
 */
@Injectable()
export class StockLedgerService {
  async record(tx: Prisma.TransactionClient, entry: LedgerEntry): Promise<void> {
    await tx.stockMovement.create({
      data: {
        productId: entry.productId,
        type: entry.type,
        quantityDelta: entry.quantityDelta,
        reasonCode: entry.reasonCode,
        stockAfter: entry.stockAfter,
        orderId: entry.orderId ?? null,
        userId: entry.userId ?? null,
        refType: entry.refType,
        refId: entry.refId,
        meta: entry.meta as Prisma.InputJsonValue | undefined,
      },
    });
  }

  async recordMany(tx: Prisma.TransactionClient, entries: LedgerEntry[]): Promise<void> {
    if (entries.length === 0) return;
    await tx.stockMovement.createMany({
      data: entries.map((e) => ({
        productId: e.productId,
        type: e.type,
        quantityDelta: e.quantityDelta,
        reasonCode: e.reasonCode,
        stockAfter: e.stockAfter,
        orderId: e.orderId ?? null,
        userId: e.userId ?? null,
        refType: e.refType,
        refId: e.refId,
      })),
    });
  }
}
