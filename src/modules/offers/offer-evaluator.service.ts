import { Injectable } from '@nestjs/common';
import { OfferType, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service.js';
import type { AppliedOffer, GiftLine, PricingWarning } from '../pricing/pricing.types.js';

/** Minimal priced line the evaluator needs (produced by the product-discount step). */
export interface EvaluableLine {
  productId: string;
  quantity: number;
  discountedUnitPriceCents: number;
}

export interface OfferEvaluationResult {
  appliedOffers: AppliedOffer[];
  gifts: GiftLine[];
  /** Per-line cents removed by BUNDLE_PRICE offers (keyed by required product id). */
  lineOfferDiscount: Map<string, number>;
  warnings: PricingWarning[];
}

type OfferWithRules = Prisma.OfferGetPayload<{
  include: { rules: { include: { giftProduct: true; requiredProduct: true } } };
}>;

/**
 * Evaluates live GIFT and BUNDLE_PRICE offers against a priced cart.
 * - BUNDLE_PRICE applies only when it is genuinely cheaper than the discounted line.
 * - GIFT is stock-aware: the gift quantity is capped by available stock and a
 *   warning is emitted when it cannot be honoured. Gift lines cost zero.
 * It never mutates stock; checkout reserves the returned gifts.
 */
@Injectable()
export class OfferEvaluatorService {
  constructor(private readonly prisma: PrismaService) {}

  async evaluate(
    lines: EvaluableLine[],
    now: Date = new Date(),
    tx?: Prisma.TransactionClient,
  ): Promise<OfferEvaluationResult> {
    const client = tx ?? this.prisma;
    const lineQty = new Map<string, number>();
    const lineUnit = new Map<string, number>();
    for (const l of lines) {
      lineQty.set(l.productId, (lineQty.get(l.productId) ?? 0) + l.quantity);
      lineUnit.set(l.productId, l.discountedUnitPriceCents);
    }
    if (lineQty.size === 0) {
      return { appliedOffers: [], gifts: [], lineOfferDiscount: new Map(), warnings: [] };
    }

    const involvedProductIds = [...lineQty.keys()];
    const offers = await client.offer.findMany({
      where: {
        isActive: true,
        startsAt: { lte: now },
        OR: [{ endsAt: null }, { endsAt: { gte: now } }],
      },
      include: { rules: { include: { giftProduct: true, requiredProduct: true } } },
    });

    // Global usage cap check needs usedCount vs maxUses (already on the row).
    const result: OfferEvaluationResult = {
      appliedOffers: [],
      gifts: [],
      lineOfferDiscount: new Map(),
      warnings: [],
    };

    // Higher priority first so a stronger bundle wins per line.
    const ordered = [...offers].sort((a, b) => b.priority - a.priority);

    for (const offer of ordered) {
      if (offer.maxUses != null && offer.usedCount >= offer.maxUses) continue;

      for (const rule of offer.rules) {
        const reqId = rule.requiredProductId;
        if (!reqId || !involvedProductIds.includes(reqId)) continue;
        const boughtQty = lineQty.get(reqId) ?? 0;
        if (boughtQty < rule.requiredQuantity) continue;

        if (offer.type === OfferType.BUNDLE_PRICE && rule.bundlePriceCents != null) {
          this.applyBundle(offer, rule, reqId, result, lineUnit, boughtQty);
        } else if (offer.type === OfferType.GIFT && rule.giftProductId) {
          await this.applyGift(offer, rule, client, result, tx);
        }
      }
    }

    return result;
  }

  private applyBundle(
    offer: OfferWithRules,
    rule: OfferWithRules['rules'][number],
    reqId: string,
    result: OfferEvaluationResult,
    lineUnit: Map<string, number>,
    boughtQty: number,
  ): void {
    const requiredQty = rule.requiredQuantity;
    const unit = lineUnit.get(reqId) ?? 0;
    // Bundle reprices exactly `requiredQty` units of the required product.
    const currentSubtotal = unit * Math.min(requiredQty, boughtQty);
    const bundleTotal = rule.bundlePriceCents ?? currentSubtotal;
    const savings = currentSubtotal - bundleTotal;
    if (savings <= 0) return; // only apply when cheaper

    result.lineOfferDiscount.set(reqId, (result.lineOfferDiscount.get(reqId) ?? 0) + savings);
    this.registerOffer(result, offer, savings);
  }

  private async applyGift(
    offer: OfferWithRules,
    rule: OfferWithRules['rules'][number],
    client: Prisma.TransactionClient | PrismaService,
    result: OfferEvaluationResult,
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    const giftProductId = rule.giftProductId as string;
    // Do not stack the same gift twice.
    if (result.gifts.some((g) => g.productId === giftProductId && g.offerId === offer.id)) return;

    const gift = await client.product.findFirst({
      where: { id: giftProductId, deletedAt: null },
      select: { id: true, nameEn: true, nameAr: true, status: true, availableStock: true },
    });
    if (!gift || gift.status !== 'LIVE') {
      result.warnings.push({
        code: 'OFFER_GIFT_OUT_OF_STOCK',
        message: `Gift for offer "${offer.name}" is unavailable`,
        offerId: offer.id,
        productId: giftProductId,
      });
      return;
    }

    // Reserve-free snapshot: cap by current available stock so we never promise a
    // gift we cannot ship. Checkout performs the authoritative atomic reserve.
    const wanted = rule.giftQuantity;
    const granted = Math.min(wanted, gift.availableStock);
    if (granted <= 0) {
      result.warnings.push({
        code: 'OFFER_GIFT_OUT_OF_STOCK',
        message: `Gift for offer "${offer.name}" is out of stock`,
        offerId: offer.id,
        productId: giftProductId,
      });
      return;
    }
    if (granted < wanted) {
      result.warnings.push({
        code: 'OFFER_GIFT_PARTIAL',
        message: `Only ${granted} of ${wanted} gift units available for "${offer.name}"`,
        offerId: offer.id,
        productId: giftProductId,
      });
    }

    result.gifts.push({
      productId: gift.id,
      nameEn: gift.nameEn,
      nameAr: gift.nameAr,
      quantity: granted,
      offerId: offer.id,
      offerName: offer.name,
    });
    // Gifts contribute no monetary discount but are registered as applied offers.
    this.registerOffer(result, offer, 0);
    void tx;
  }

  private registerOffer(result: OfferEvaluationResult, offer: OfferWithRules, discountCents: number): void {
    const existing = result.appliedOffers.find((o) => o.offerId === offer.id);
    if (existing) {
      existing.discountCents += discountCents;
      return;
    }
    result.appliedOffers.push({
      offerId: offer.id,
      name: offer.name,
      type: offer.type as 'GIFT' | 'BUNDLE_PRICE',
      discountCents,
    });
  }
}
