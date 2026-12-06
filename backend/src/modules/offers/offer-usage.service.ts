import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AppException } from '../../common/exceptions/app.exception.js';
import { ErrorCodes } from '../../common/exceptions/error-codes.js';

export interface OfferConsumeInput {
  orderId: string;
  /** Applied offer ids (duplicates ignored; sorted for stable lock order). */
  offerIds: string[];
}

/**
 * Atomically consumes / releases Offer.usedCount slots inside the caller's
 * checkout or cancel transaction. Consumption uses a conditional UPDATE so
 * concurrent checkouts cannot overshoot maxUses (CAS: usedCount < maxUses).
 */
@Injectable()
export class OfferUsageService {
  async consume(tx: Prisma.TransactionClient, input: OfferConsumeInput): Promise<void> {
    const unique = [...new Set(input.offerIds.filter(Boolean))].sort((a, b) =>
      a.localeCompare(b),
    );
    for (const offerId of unique) {
      const rows = await tx.$queryRaw<{ id: string; usedCount: number }[]>`
        UPDATE "Offer"
        SET "usedCount" = "usedCount" + 1,
            "updatedAt" = now()
        WHERE "id" = ${offerId}::uuid
          AND ("maxUses" IS NULL OR "usedCount" < "maxUses")
        RETURNING "id", "usedCount"
      `;
      if (rows.length === 0) {
        throw new AppException({
          code: ErrorCodes.OFFER_LIMIT_REACHED,
          message: 'Offer usage limit reached',
          status: HttpStatus.CONFLICT,
        });
      }
      await tx.offerRedemption.create({
        data: {
          offerId,
          orderId: input.orderId,
          released: false,
        },
      });
    }
  }

  /** Idempotent: releasing an already-released (or absent) usage is a no-op. */
  async release(tx: Prisma.TransactionClient, orderId: string): Promise<void> {
    const active = await tx.offerRedemption.findMany({
      where: { orderId, released: false },
      select: { id: true, offerId: true },
    });
    if (active.length === 0) return;

    const offerIds = [...new Set(active.map((r) => r.offerId))].sort((a, b) =>
      a.localeCompare(b),
    );
    for (const offerId of offerIds) {
      await tx.$queryRaw`
        UPDATE "Offer"
        SET "usedCount" = "usedCount" - 1,
            "updatedAt" = now()
        WHERE "id" = ${offerId}::uuid
          AND "usedCount" > 0
      `;
    }
    await tx.offerRedemption.updateMany({
      where: { orderId, released: false },
      data: { released: true },
    });
  }
}
