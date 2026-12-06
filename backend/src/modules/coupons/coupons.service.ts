import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Coupon, CouponType, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { CouponInvalidException } from '../../common/exceptions/coupon-invalid.exception.js';
import { ErrorCodes } from '../../common/exceptions/error-codes.js';
import type { CreateCouponDto } from './dto/create-coupon.dto.js';
import type { UpdateCouponDto } from './dto/update-coupon.dto.js';

export interface CouponValidationContext {
  /** Cart subtotal (integer piastres) after product discounts + offers. */
  eligibleSubtotalCents: number;
  productIds: string[];
  categoryIds: string[];
  userId?: string | null;
  /** Normalized guest email when userId is absent (per-user / first-order limits). */
  guestEmail?: string | null;
  /** Normalized guest phone when userId is absent. */
  guestPhone?: string | null;
  /**
   * Whether this buyer has zero prior non-cancelled orders.
   * `undefined` = unknown → firstOrderOnly fails closed (QA-0067).
   */
  isFirstOrder?: boolean;
  now?: Date;
  tx?: Prisma.TransactionClient;
}

export interface ValidatedCoupon {
  couponId: string;
  code: string;
  type: CouponType;
  discountCents: number;
  freeShipping: boolean;
}

/**
 * Validates a coupon code against the cart and returns its computed discount.
 * Throws CouponInvalidException with a stable code on any failure. Does NOT
 * redeem — redemption is a separate atomic step inside the order transaction.
 */
@Injectable()
export class CouponsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async validate(code: string, ctx: CouponValidationContext): Promise<ValidatedCoupon> {
    const now = ctx.now ?? new Date();
    const client = ctx.tx ?? this.prisma;
    const normalized = code.trim().toUpperCase();

    const coupon = await client.coupon.findUnique({ where: { code: normalized } });
    if (!coupon || !coupon.isActive) {
      throw new CouponInvalidException(ErrorCodes.COUPON_INVALID, 'Coupon is not valid');
    }
    if (coupon.startsAt > now || (coupon.endsAt && coupon.endsAt < now)) {
      throw new CouponInvalidException(ErrorCodes.COUPON_EXPIRED, 'Coupon is expired or not yet active');
    }
    if (!this.scopeMatches(coupon, ctx.productIds, ctx.categoryIds)) {
      throw new CouponInvalidException(
        ErrorCodes.COUPON_NOT_APPLICABLE,
        'Coupon does not apply to items in the cart',
      );
    }
    if (coupon.minSubtotalCents != null && ctx.eligibleSubtotalCents < coupon.minSubtotalCents) {
      throw new CouponInvalidException(
        ErrorCodes.COUPON_MIN_SUBTOTAL,
        `Cart must reach at least the minimum subtotal for this coupon`,
      );
    }

    // Optimistic usage checks (authoritative re-check under FOR UPDATE happens at redeem).
    if (coupon.usageLimit != null) {
      const used = await client.couponRedemption.count({
        where: { couponId: coupon.id, released: false },
      });
      if (used >= coupon.usageLimit) {
        throw new CouponInvalidException(ErrorCodes.COUPON_LIMIT_REACHED, 'Coupon usage limit reached');
      }
    }
    // Fail closed: unknown or explicitly-not-first rejects firstOrderOnly (QA-0067).
    if (coupon.firstOrderOnly && ctx.isFirstOrder !== true) {
      throw new CouponInvalidException(ErrorCodes.COUPON_NOT_APPLICABLE, 'Coupon is for first orders only');
    }
    if (coupon.perUserLimit != null) {
      const mine = await this.countIdentityRedemptions(client, coupon.id, ctx);
      if (mine >= coupon.perUserLimit) {
        throw new CouponInvalidException(ErrorCodes.COUPON_LIMIT_REACHED, 'You have already used this coupon');
      }
    }

    return this.computeDiscount(coupon, ctx.eligibleSubtotalCents);
  }

  private computeDiscount(
    coupon: { id: string; code: string; type: CouponType; value: number; maxDiscountCents: number | null },
    eligibleSubtotalCents: number,
  ): ValidatedCoupon {
    let discountCents = 0;
    let freeShipping = false;
    switch (coupon.type) {
      case CouponType.PERCENT:
        discountCents = Math.round((eligibleSubtotalCents * coupon.value) / 100);
        if (coupon.maxDiscountCents != null) discountCents = Math.min(discountCents, coupon.maxDiscountCents);
        break;
      case CouponType.FIXED:
        discountCents = Math.min(coupon.value, eligibleSubtotalCents);
        break;
      case CouponType.FREE_SHIPPING:
        freeShipping = true;
        break;
    }
    discountCents = Math.max(0, Math.min(discountCents, eligibleSubtotalCents));
    return { couponId: coupon.id, code: coupon.code, type: coupon.type, discountCents, freeShipping };
  }

  private scopeMatches(coupon: Coupon, productIds: string[], categoryIds: string[]): boolean {
    const productScope = this.asStringArray(coupon.productIds);
    const categoryScope = this.asStringArray(coupon.categoryIds);
    if (productScope.length === 0 && categoryScope.length === 0) return true;
    const productHit = productScope.some((p) => productIds.includes(p));
    const categoryHit = categoryScope.some((c) => categoryIds.includes(c));
    return productHit || categoryHit;
  }

  private asStringArray(value: Prisma.JsonValue | null): string[] {
    return Array.isArray(value) ? value.map((v) => String(v)) : [];
  }

  /**
   * Counts active redemptions for a signed-in user or guest email/phone fingerprint.
   * Without any identity, returns a sentinel that trips perUserLimit (fail closed).
   */
  private countIdentityRedemptions(
    client: Prisma.TransactionClient | PrismaService,
    couponId: string,
    ctx: CouponValidationContext,
  ): Promise<number> {
    if (ctx.userId) {
      return client.couponRedemption.count({
        where: { couponId, userId: ctx.userId, released: false },
      });
    }
    const guestEmail = ctx.guestEmail?.trim().toLowerCase() || null;
    const guestPhone = ctx.guestPhone || null;
    if (!guestEmail && !guestPhone) return Promise.resolve(Number.MAX_SAFE_INTEGER);
    const or: Prisma.CouponRedemptionWhereInput[] = [];
    if (guestEmail) or.push({ guestEmail });
    if (guestPhone) or.push({ guestPhone });
    return client.couponRedemption.count({
      where: { couponId, released: false, OR: or },
    });
  }

  /** Resolve a coupon by id (used when reading a stored cart coupon). */
  async findById(couponId: string): Promise<{ code: string } | null> {
    const c = await this.prisma.coupon.findUnique({ where: { id: couponId }, select: { code: true } });
    return c;
  }

  async getByCode(code: string) {
    const c = await this.prisma.coupon.findUnique({ where: { code: code.trim().toUpperCase() } });
    if (!c) throw new NotFoundException('Coupon not found');
    return { id: c.id, code: c.code, isActive: c.isActive };
  }

  // ─────────────────────────────── admin ───────────────────────────────

  listAdmin() {
    return this.prisma.coupon.findMany({
      select: {
        id: true, code: true, type: true, value: true, maxDiscountCents: true,
        startsAt: true, endsAt: true, isActive: true, usageLimit: true,
        perUserLimit: true, minSubtotalCents: true, firstOrderOnly: true,
        categoryIds: true, productIds: true, updatedAt: true,
        _count: { select: { redemptions: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getAdmin(id: string) {
    const coupon = await this.prisma.coupon.findUnique({
      where: { id },
      include: { _count: { select: { redemptions: true } } },
    });
    if (!coupon) throw new NotFoundException('Coupon not found');
    return coupon;
  }

  async create(dto: CreateCouponDto, adminId: string) {
    const code = dto.code.trim().toUpperCase();
    const existing = await this.prisma.coupon.findUnique({ where: { code }, select: { id: true } });
    if (existing) throw new ConflictException('Coupon code already exists');
    const coupon = await this.prisma.coupon.create({
      data: {
        code,
        type: dto.type,
        value: dto.value,
        maxDiscountCents: dto.maxDiscountCents ?? null,
        startsAt: new Date(dto.startsAt),
        endsAt: dto.endsAt ? new Date(dto.endsAt) : null,
        isActive: dto.isActive ?? true,
        usageLimit: dto.usageLimit ?? null,
        perUserLimit: dto.perUserLimit ?? 1,
        minSubtotalCents: dto.minSubtotalCents ?? null,
        firstOrderOnly: dto.firstOrderOnly ?? false,
        categoryIds: dto.categoryIds ?? Prisma.DbNull,
        productIds: dto.productIds ?? Prisma.DbNull,
      },
    });
    await this.audit.log({
      entity: 'Coupon', entityId: coupon.id, action: 'CREATE',
      after: { ...dto, code }, userId: adminId,
    });
    return { id: coupon.id, code: coupon.code, isActive: coupon.isActive };
  }

  async update(id: string, dto: UpdateCouponDto, adminId: string) {
    const before = await this.getAdmin(id);
    await this.prisma.coupon.update({
      where: { id },
      data: {
        type: dto.type,
        value: dto.value,
        maxDiscountCents: dto.maxDiscountCents,
        startsAt: dto.startsAt ? new Date(dto.startsAt) : undefined,
        endsAt: dto.endsAt ? new Date(dto.endsAt) : undefined,
        isActive: dto.isActive,
        usageLimit: dto.usageLimit,
        perUserLimit: dto.perUserLimit,
        minSubtotalCents: dto.minSubtotalCents,
        firstOrderOnly: dto.firstOrderOnly,
        categoryIds: dto.categoryIds ?? undefined,
        productIds: dto.productIds ?? undefined,
      },
    });
    await this.audit.log({
      entity: 'Coupon', entityId: id, action: 'UPDATE',
      before: { type: before.type, value: before.value, isActive: before.isActive }, after: dto, userId: adminId,
    });
    return this.getAdmin(id);
  }

  async deactivate(id: string, adminId: string) {
    await this.getAdmin(id);
    await this.prisma.coupon.update({ where: { id }, data: { isActive: false } });
    await this.audit.log({ entity: 'Coupon', entityId: id, action: 'DEACTIVATE', userId: adminId });
    return { id, isActive: false };
  }

  async redemptions(id: string, query: { skip: number; limit: number }) {
    await this.getAdmin(id);
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.couponRedemption.findMany({
        where: { couponId: id },
        select: { id: true, userId: true, orderId: true, amountCents: true, released: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
        skip: query.skip,
        take: query.limit,
      }),
      this.prisma.couponRedemption.count({ where: { couponId: id } }),
    ]);
    return { items: rows, total };
  }
}
