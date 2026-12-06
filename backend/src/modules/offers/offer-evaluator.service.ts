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

interface Candidate {
  offer: OfferWithRules;
  rule: OfferWithRules['rules'][number];
  productId: string;
  /** Monetary saving for BUNDLE_PRICE; 0 for GIFT (priority still decides). */
  savings: number;
  kind: 'BUNDLE' | 'GIFT';
}

/**
 * Evaluates live GIFT and BUNDLE_PRICE offers against a priced cart.
 * Winner-takes-all per product: highest priority wins; equal priority → best
 * saving. Offers never stack on the same line (QA-0069).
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

    const result: OfferEvaluationResult = {
      appliedOffers: [],
      gifts: [],
      lineOfferDiscount: new Map(),
      warnings: [],
    };

    const candidatesByProduct = new Map<string, Candidate[]>();

    for (const offer of offers) {
      if (offer.maxUses != null && offer.usedCount >= offer.maxUses) continue;

      for (const rule of offer.rules) {
        const reqId = rule.requiredProductId;
        if (!reqId || !involvedProductIds.includes(reqId)) continue;
        const boughtQty = lineQty.get(reqId) ?? 0;
        if (boughtQty < rule.requiredQuantity) continue;

        if (offer.type === OfferType.BUNDLE_PRICE && rule.bundlePriceCents != null) {
          const savings = this.bundleSavings(rule, reqId, lineUnit, boughtQty);
          if (savings <= 0) continue;
          this.pushCandidate(candidatesByProduct, {
            offer,
            rule,
            productId: reqId,
            savings,
            kind: 'BUNDLE',
          });
        } else if (offer.type === OfferType.GIFT && rule.giftProductId) {
          this.pushCandidate(candidatesByProduct, {
            offer,
            rule,
            productId: reqId,
            savings: 0,
            kind: 'GIFT',
          });
        }
      }
    }

    for (const [, candidates] of candidatesByProduct) {
      const winner = this.pickWinner(candidates);
      if (!winner) continue;
      if (winner.kind === 'BUNDLE') {
        result.lineOfferDiscount.set(winner.productId, winner.savings);
        this.registerOffer(result, winner.offer, winner.savings);
      } else {
        await this.applyGift(winner.offer, winner.rule, client, result, tx);
      }
    }

    return result;
  }

  private pushCandidate(
    map: Map<string, Candidate[]>,
    candidate: Candidate,
  ): void {
    const list = map.get(candidate.productId) ?? [];
    list.push(candidate);
    map.set(candidate.productId, list);
  }

  /** Highest priority first; ties → highest saving. */
  private pickWinner(candidates: Candidate[]): Candidate | null {
    if (candidates.length === 0) return null;
    return [...candidates].sort((a, b) => {
      if (b.offer.priority !== a.offer.priority) return b.offer.priority - a.offer.priority;
      return b.savings - a.savings;
    })[0]!;
  }

  private bundleSavings(
    rule: OfferWithRules['rules'][number],
    reqId: string,
    lineUnit: Map<string, number>,
    boughtQty: number,
  ): number {
    const requiredQty = rule.requiredQuantity;
    const unit = lineUnit.get(reqId) ?? 0;
    const currentSubtotal = unit * Math.min(requiredQty, boughtQty);
    const bundleTotal = rule.bundlePriceCents ?? currentSubtotal;
    return currentSubtotal - bundleTotal;
  }

  private async applyGift(
    offer: OfferWithRules,
    rule: OfferWithRules['rules'][number],
    client: Prisma.TransactionClient | PrismaService,
    result: OfferEvaluationResult,
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    const giftProductId = rule.giftProductId as string;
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
