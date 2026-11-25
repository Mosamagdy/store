import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';

export interface RedeemInput {
  couponId: string;
  orderId: string;
  userId?: string | null;
  amountCents: number;
}

/**
 * Writes coupon redemption rows. Called inside the order transaction so a
 * redemption can never outlive (or precede) the order that used it. `release`
 * marks the redemption as returned when its order is cancelled, freeing quota.
 */
@Injectable()
export class CouponRedemptionService {
  async redeem(tx: Prisma.TransactionClient, input: RedeemInput): Promise<void> {
    await tx.couponRedemption.create({
      data: {
        couponId: input.couponId,
        orderId: input.orderId,
        userId: input.userId ?? null,
        amountCents: input.amountCents,
        released: false,
      },
    });
  }

  /** Idempotent: releasing an already-released (or absent) redemption is a no-op. */
  async release(tx: Prisma.TransactionClient, orderId: string): Promise<void> {
    await tx.couponRedemption.updateMany({
      where: { orderId, released: false },
      data: { released: true },
    });
  }

  async findActiveByOrder(tx: Prisma.TransactionClient, orderId: string): Promise<{ couponId: string; amountCents: number } | null> {
    const row = await tx.couponRedemption.findUnique({
      where: { orderId },
      select: { couponId: true, amountCents: true, released: true },
    });
    if (!row || row.released) return null;
    return { couponId: row.couponId, amountCents: row.amountCents };
  }
}
