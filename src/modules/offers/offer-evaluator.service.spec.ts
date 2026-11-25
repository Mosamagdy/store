import { OfferType } from '@prisma/client';
import { OfferEvaluatorService } from './offer-evaluator.service.js';
import type { EvaluableLine } from './offer-evaluator.service.js';

type OfferRow = {
  id: string;
  name: string;
  type: OfferType;
  priority: number;
  maxUses: number | null;
  usedCount: number;
  isActive: boolean;
  startsAt: Date;
  endsAt: Date | null;
  rules: Array<{
    id: string;
    requiredProductId: string | null;
    requiredQuantity: number;
    giftProductId: string | null;
    giftQuantity: number;
    bundlePriceCents: number | null;
    giftProduct: null;
    requiredProduct: null;
  }>;
};

function bundleOffer(overrides: Partial<OfferRow> & { id: string; name: string }): OfferRow {
  return {
    type: OfferType.BUNDLE_PRICE,
    priority: 0,
    maxUses: null,
    usedCount: 0,
    isActive: true,
    startsAt: new Date('2020-01-01'),
    endsAt: null,
    rules: [
      {
        id: `${overrides.id}-rule`,
        requiredProductId: 'p1',
        requiredQuantity: 1,
        giftProductId: null,
        giftQuantity: 1,
        bundlePriceCents: 8_000,
        giftProduct: null,
        requiredProduct: null,
      },
    ],
    ...overrides,
  };
}

function setup(offers: OfferRow[]) {
  const prisma = {
    offer: { findMany: jest.fn().mockResolvedValue(offers) },
    product: { findFirst: jest.fn() },
  };
  const service = new OfferEvaluatorService(prisma as never);
  return { service, prisma };
}

const line = (overrides: Partial<EvaluableLine> = {}): EvaluableLine => ({
  productId: 'p1',
  quantity: 1,
  discountedUnitPriceCents: 10_000,
  ...overrides,
});

describe('OfferEvaluatorService (winner-takes-all)', () => {
  it('applies only the highest-priority offer per product (does not stack)', async () => {
    const { service } = setup([
      bundleOffer({
        id: 'low',
        name: 'Low',
        priority: 1,
        rules: [
          {
            id: 'r-low',
            requiredProductId: 'p1',
            requiredQuantity: 1,
            giftProductId: null,
            giftQuantity: 1,
            bundlePriceCents: 7_000, // saves 3000
            giftProduct: null,
            requiredProduct: null,
          },
        ],
      }),
      bundleOffer({
        id: 'high',
        name: 'High',
        priority: 10,
        rules: [
          {
            id: 'r-high',
            requiredProductId: 'p1',
            requiredQuantity: 1,
            giftProductId: null,
            giftQuantity: 1,
            bundlePriceCents: 9_000, // saves 1000 — smaller saving, higher priority
            giftProduct: null,
            requiredProduct: null,
          },
        ],
      }),
    ]);

    const result = await service.evaluate([line()]);

    expect(result.lineOfferDiscount.get('p1')).toBe(1_000);
    expect(result.appliedOffers).toHaveLength(1);
    expect(result.appliedOffers[0]?.offerId).toBe('high');
  });

  it('breaks equal priority by choosing the best (highest) saving', async () => {
    const { service } = setup([
      bundleOffer({
        id: 'weak',
        name: 'Weak',
        priority: 5,
        rules: [
          {
            id: 'r-weak',
            requiredProductId: 'p1',
            requiredQuantity: 1,
            giftProductId: null,
            giftQuantity: 1,
            bundlePriceCents: 9_000, // saves 1000
            giftProduct: null,
            requiredProduct: null,
          },
        ],
      }),
      bundleOffer({
        id: 'strong',
        name: 'Strong',
        priority: 5,
        rules: [
          {
            id: 'r-strong',
            requiredProductId: 'p1',
            requiredQuantity: 1,
            giftProductId: null,
            giftQuantity: 1,
            bundlePriceCents: 6_000, // saves 4000
            giftProduct: null,
            requiredProduct: null,
          },
        ],
      }),
    ]);

    const result = await service.evaluate([line()]);

    expect(result.lineOfferDiscount.get('p1')).toBe(4_000);
    expect(result.appliedOffers).toHaveLength(1);
    expect(result.appliedOffers[0]?.offerId).toBe('strong');
  });

  it('does not apply an exhausted maxUses offer', async () => {
    const { service } = setup([
      bundleOffer({
        id: 'done',
        name: 'Done',
        priority: 10,
        maxUses: 1,
        usedCount: 1,
        rules: [
          {
            id: 'r-done',
            requiredProductId: 'p1',
            requiredQuantity: 1,
            giftProductId: null,
            giftQuantity: 1,
            bundlePriceCents: 5_000,
            giftProduct: null,
            requiredProduct: null,
          },
        ],
      }),
    ]);

    const result = await service.evaluate([line()]);
    expect(result.lineOfferDiscount.size).toBe(0);
    expect(result.appliedOffers).toHaveLength(0);
  });
});
