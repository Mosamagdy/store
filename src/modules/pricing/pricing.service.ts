import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service.js';
import { clampDiscountCents } from '../../common/utils/money.util.js';
import { DiscountResolverService } from '../discounts/discount-resolver.service.js';
import { OfferEvaluatorService } from '../offers/offer-evaluator.service.js';
import { CouponsService } from '../coupons/coupons.service.js';
import { ShippingService } from '../shipping/shipping.service.js';
import type {
  AppliedCoupon,
  PricingContext,
  PricingInputLine,
  PricingLine,
  PricingResult,
} from './pricing.types.js';

interface LoadedProduct {
  id: string;
  sku: string;
  nameEn: string;
  nameAr: string;
  basePriceCents: number;
  availableStock: number;
  status: string;
  categoryId: string;
  currency: string;
}

/**
 * SINGLE SOURCE OF TRUTH for pricing and totals. Pure with respect to writes:
 * it reads products/discounts/offers/coupons/shipping and returns a PricingResult.
 * Cart display, checkout preview and order creation ALL call this, so the same
 * input always yields the same numbers. Client-supplied totals are never read.
 *
 * Pipeline order (fixed): product discounts -> offers -> coupon -> shipping -> totals.
 */
@Injectable()
export class PricingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly discounts: DiscountResolverService,
    private readonly offers: OfferEvaluatorService,
    private readonly coupons: CouponsService,
    private readonly shipping: ShippingService,
  ) {}

  async calculate(
    inputLines: PricingInputLine[],
    ctx: PricingContext = {},
    tx?: Prisma.TransactionClient,
  ): Promise<PricingResult> {
    const now = ctx.now ?? new Date();
    if (inputLines.length === 0) return this.emptyResult();

    const productIds = [...new Set(inputLines.map((l) => l.productId))];
    const products = await this.loadProducts(productIds, tx);
    const productMap = new Map(products.map((p) => [p.id, p]));

    // Merge duplicate product rows into a single quantity.
    const qtyByProduct = new Map<string, number>();
    for (const l of inputLines) {
      if (l.quantity <= 0) continue;
      qtyByProduct.set(l.productId, (qtyByProduct.get(l.productId) ?? 0) + l.quantity);
    }

    // 1) base lines
    const lines: PricingLine[] = [];
    for (const [productId, quantity] of qtyByProduct) {
      const product = productMap.get(productId);
      if (!product) throw new NotFoundException(`Product ${productId} not found`);
      lines.push({
        productId,
        nameEn: product.nameEn,
        nameAr: product.nameAr,
        sku: product.sku,
        quantity,
        baseUnitPriceCents: product.basePriceCents,
        discountedUnitPriceCents: product.basePriceCents,
        productDiscountCents: 0,
        discountId: null,
        discountLabel: null,
        availableStock: product.availableStock,
        isLive: product.status === 'LIVE',
      });
    }

    // 2) product discounts
    await this.applyProductDiscounts(lines, productMap, now, tx);

    // 3) offers (bundle discounts + free gifts)
    const offerEval = await this.offers.evaluate(
      lines.map((l) => ({ productId: l.productId, quantity: l.quantity, discountedUnitPriceCents: l.discountedUnitPriceCents })),
      now,
      tx,
    );
    const offerDiscountByLine = offerEval.lineOfferDiscount;

    const subtotalCents = lines.reduce((s, l) => s + l.baseUnitPriceCents * l.quantity, 0);
    const productDiscountCents = lines.reduce((s, l) => s + l.productDiscountCents, 0);
    const offerDiscountCents = [...offerDiscountByLine.values()].reduce((s, v) => s + v, 0);

    const eligibleSubtotalCents = Math.max(0, subtotalCents - productDiscountCents - offerDiscountCents);

    // 4) coupon
    let coupon: AppliedCoupon | null = null;
    if (ctx.couponCode) {
      const categoryIds = [...new Set(lines.map((l) => productMap.get(l.productId)?.categoryId).filter(Boolean) as string[])];
      const validated = await this.coupons.validate(ctx.couponCode, {
        eligibleSubtotalCents,
        productIds: lines.map((l) => l.productId),
        categoryIds,
        userId: ctx.userId ?? null,
        guestEmail: ctx.guestEmail ?? null,
        guestPhone: ctx.guestPhone ?? null,
        isFirstOrder: ctx.isFirstOrder,
        now,
        tx,
      });
      coupon = {
        code: validated.code,
        couponId: validated.couponId,
        discountCents: validated.discountCents,
        freeShipping: validated.freeShipping,
      };
    }

    // 5) shipping
    const subtotalAfterDiscounts = Math.max(0, eligibleSubtotalCents - (coupon?.discountCents ?? 0));
    const shippingResolution = await this.shipping.resolve(ctx.governorateCode, subtotalAfterDiscounts, tx);
    let shippingCents = shippingResolution.shippingCents;
    if (coupon?.freeShipping) shippingCents = 0;

    // 6) totals
    return this.computeTotals({
      lines,
      gifts: offerEval.gifts,
      appliedOffers: offerEval.appliedOffers,
      coupon,
      warnings: offerEval.warnings,
      subtotalCents,
      productDiscountCents,
      offerDiscountCents,
      shippingCents,
      products,
    });
  }

  private async applyProductDiscounts(
    lines: PricingLine[],
    productMap: Map<string, LoadedProduct>,
    now: Date,
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    const priceByProduct = new Map(lines.map((l) => [l.productId, productMap.get(l.productId)!.basePriceCents]));
    const best = await this.discounts.bestForProducts(priceByProduct, now, tx);
    for (const line of lines) {
      const d = best.get(line.productId);
      if (!d) continue;
      const base = priceByProduct.get(line.productId) ?? 0;
      const perUnitReduction =
        d.type === 'PERCENT' ? Math.round((base * d.value) / 100) : Math.min(d.value, base);
      const discountedUnit = Math.max(0, base - perUnitReduction);
      line.discountedUnitPriceCents = discountedUnit;
      line.productDiscountCents = clampDiscountCents((base - discountedUnit) * line.quantity, base * line.quantity);
      line.discountId = d.discountId;
      line.discountLabel = d.name;
    }
  }

  private computeTotals(args: {
    lines: PricingLine[];
    gifts: PricingResult['gifts'];
    appliedOffers: PricingResult['appliedOffers'];
    coupon: AppliedCoupon | null;
    warnings: PricingResult['warnings'];
    subtotalCents: number;
    productDiscountCents: number;
    offerDiscountCents: number;
    shippingCents: number;
    products: LoadedProduct[];
  }): PricingResult {
    const couponDiscountCents = args.coupon?.discountCents ?? 0;
    const discountTotalCents = clampDiscountCents(
      args.productDiscountCents + args.offerDiscountCents + couponDiscountCents,
      args.subtotalCents,
    );
    const totalCents = Math.max(0, args.subtotalCents - discountTotalCents) + args.shippingCents;
    const currency = args.products[0]?.currency ?? 'EGP';

    return {
      lines: args.lines,
      gifts: args.gifts,
      appliedOffers: args.appliedOffers,
      coupon: args.coupon,
      warnings: args.warnings,
      subtotalCents: args.subtotalCents,
      productDiscountCents: args.productDiscountCents,
      offerDiscountCents: args.offerDiscountCents,
      couponDiscountCents,
      discountTotalCents,
      shippingCents: args.shippingCents,
      totalCents,
      currency,
    };
  }

  private async loadProducts(ids: string[], tx?: Prisma.TransactionClient): Promise<LoadedProduct[]> {
    const client = tx ?? this.prisma;
    const rows = await client.product.findMany({
      where: { id: { in: ids }, deletedAt: null },
      select: {
        id: true, sku: true, nameEn: true, nameAr: true, basePriceCents: true,
        availableStock: true, status: true, categoryId: true, currency: true,
      },
    });
    return rows;
  }

  private emptyResult(): PricingResult {
    return {
      lines: [],
      gifts: [],
      appliedOffers: [],
      coupon: null,
      warnings: [],
      subtotalCents: 0,
      productDiscountCents: 0,
      offerDiscountCents: 0,
      couponDiscountCents: 0,
      discountTotalCents: 0,
      shippingCents: 0,
      totalCents: 0,
      currency: 'EGP',
    };
  }
}
