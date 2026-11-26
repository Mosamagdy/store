import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { CouponInvalidException } from '../../common/exceptions/coupon-invalid.exception.js';
import { ErrorCodes } from '../../common/exceptions/error-codes.js';

export interface RedeemInput {
  couponId: string;
  orderId: string;
  userId?: string | null;
  guestEmail?: string | null;
  guestPhone?: string | null;
  amountCents: number;
}

/**
 * Writes coupon redemption rows. Called inside the order transaction so a
 * redemption can never outlive (or precede) the order that used it. Usage and
 * per-user/guest limits are re-checked under `SELECT … FOR UPDATE` on the
 * coupon row so concurrent checkouts cannot over-redeem (QA-0043/0044).
 * `release` marks the redemption as returned when its order is cancelled,
 * freeing quota.
 */
@Injectable()
export class CouponRedemptionService {
  /**
   * Acquire the coupon row lock early in a checkout transaction (before stock)
   * so concurrent redemptions share a stable lock order with Product updates.
   */
  async lock(tx: Prisma.TransactionClient, couponId: string): Promise<void> {
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "Coupon" WHERE "id" = ${couponId}::uuid FOR UPDATE
    `;
    if (locked.length === 0) {
      throw new CouponInvalidException(ErrorCodes.COUPON_INVALID, 'Coupon is not valid');
    }
  }

  async redeem(tx: Prisma.TransactionClient, input: RedeemInput): Promise<void> {
    const locked = await tx.$queryRaw<
      { id: string; usageLimit: number | null; perUserLimit: number | null }[]
    >`
      SELECT "id", "usageLimit", "perUserLimit"
      FROM "Coupon"
      WHERE "id" = ${input.couponId}::uuid
      FOR UPDATE
    `;
    const coupon = locked[0];
    if (!coupon) {
      throw new CouponInvalidException(ErrorCodes.COUPON_INVALID, 'Coupon is not valid');
    }

    if (coupon.usageLimit != null) {
      const used = await tx.couponRedemption.count({
        where: { couponId: coupon.id, released: false },
      });
      if (used >= coupon.usageLimit) {
        throw new CouponInvalidException(
          ErrorCodes.COUPON_LIMIT_REACHED,
          'Coupon usage limit reached',
        );
      }
    }

    if (coupon.perUserLimit != null) {
      const mine = await this.countForIdentity(tx, coupon.id, input);
      if (mine >= coupon.perUserLimit) {
        throw new CouponInvalidException(
          ErrorCodes.COUPON_LIMIT_REACHED,
          'You have already used this coupon',
        );
      }
    }

    await tx.couponRedemption.create({
      data: {
        couponId: input.couponId,
        orderId: input.orderId,
        userId: input.userId ?? null,
        guestEmail: input.guestEmail?.trim().toLowerCase() || null,
        guestPhone: input.guestPhone ?? null,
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

  async findActiveByOrder(
    tx: Prisma.TransactionClient,
    orderId: string,
  ): Promise<{ couponId: string; amountCents: number } | null> {
    const row = await tx.couponRedemption.findUnique({
      where: { orderId },
      select: { couponId: true, amountCents: true, released: true },
    });
    if (!row || row.released) return null;
    return { couponId: row.couponId, amountCents: row.amountCents };
  }

  private countForIdentity(
    tx: Prisma.TransactionClient,
    couponId: string,
    input: RedeemInput,
  ): Promise<number> {
    if (input.userId) {
      return tx.couponRedemption.count({
        where: { couponId, userId: input.userId, released: false },
      });
    }
    const guestEmail = input.guestEmail?.trim().toLowerCase() || null;
    const guestPhone = input.guestPhone || null;
    if (!guestEmail && !guestPhone) {
      // No fingerprint → cannot prove uniqueness; block per-user coupons (fail closed).
      return Promise.resolve(Number.MAX_SAFE_INTEGER);
    }
    const or: Prisma.CouponRedemptionWhereInput[] = [];
    if (guestEmail) or.push({ guestEmail });
    if (guestPhone) or.push({ guestPhone });
    return tx.couponRedemption.count({
      where: { couponId, released: false, OR: or },
    });
  }
}
