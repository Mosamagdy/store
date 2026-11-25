import { NotFoundException } from '@nestjs/common';
import { CouponType, DiscountType } from '@prisma/client';
import { PricingService } from './pricing.service.js';
import { AppException } from '../../common/exceptions/app.exception.js';
import { ErrorCodes } from '../../common/exceptions/error-codes.js';
import type { PricingInputLine, PricingResult } from './pricing.types.js';

const NOW = new Date('2026-04-01T12:00:00.000Z');

interface ProductRow {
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

function productRow(overrides: Partial<ProductRow> = {}): ProductRow {
  return {
    id: 'p1',
    sku: 'EXR-1',
    nameEn: 'Toy',
    nameAr: 'لعبة',
    basePriceCents: 10_000,
    availableStock: 10,
    status: 'LIVE',
    categoryId: 'c1',
    currency: 'EGP',
    ...overrides,
  };
}

interface Options {
  products?: ProductRow[];
  discount?: { discountId: string; name: string; type: DiscountType; value: number };
  offerDiscountCents?: number;
  gift?: boolean;
  coupon?: { couponId: string; code: string; type: CouponType; discountCents: number; freeShipping: boolean };
  couponError?: Error;
  shippingCents?: number;
}

function setup(options: Options = {}) {
  const products = options.products ?? [productRow()];

  const prisma = { product: { findMany: jest.fn().mockResolvedValue(products) } };
  const discounts = {
    bestForProducts: jest.fn().mockResolvedValue(
      options.discount
        ? new Map([[products[0]!.id, { ...options.discount, discountId: options.discount.discountId }]])
        : new Map(),
    ),
  };
  const offerDiscount = new Map<string, number>(
    options.offerDiscountCents
      ? [[products[0]!.id, options.offerDiscountCents]]
      : [],
  );
  const offers = {
    evaluate: jest.fn().mockResolvedValue({
      appliedOffers: options.offerDiscountCents
        ? [{ offerId: 'o1', name: 'Bundle', type: 'BUNDLE_PRICE', discountCents: options.offerDiscountCents }]
        : [],
      gifts: options.gift
        ? [{ productId: 'p2', nameEn: 'Gift', nameAr: 'هدية', quantity: 1, offerId: 'o1', offerName: 'Gift offer' }]
        : [],
      lineOfferDiscount: offerDiscount,
      warnings: [],
    }),
  };
  const coupons = {
    validate: options.couponError
      ? jest.fn().mockRejectedValue(options.couponError)
      : jest.fn().mockResolvedValue(options.coupon),
  };
  const shipping = {
    resolve: jest.fn().mockResolvedValue({
      shippingCents: options.shippingCents ?? 1_000,
      zone: null,
      freeBecauseSubtotal: false,
    }),
  };

  const service = new PricingService(
    prisma as never,
    discounts as never,
    offers as never,
    coupons as never,
    shipping as never,
  );
  return { service, prisma, discounts, offers, coupons, shipping };
}

const lines = (...qty: number[]): PricingInputLine[] =>
  qty.map((quantity) => ({ productId: 'p1', quantity }));

describe('PricingService', () => {
  it('returns an empty result without touching the database for an empty cart', async () => {
    const { service, prisma, shipping } = setup();
    const result = await service.calculate([], { now: NOW });
    expect(result.totalCents).toBe(0);
    expect(result.lines).toEqual([]);
    expect(prisma.product.findMany).not.toHaveBeenCalled();
    expect(shipping.resolve).not.toHaveBeenCalled();
  });

  it('fails when a requested product does not exist', async () => {
    const { service } = setup({ products: [] });
    await expect(service.calculate([{ productId: 'missing', quantity: 1 }], { now: NOW }))
      .rejects.toThrow(NotFoundException);
  });

  it('prices from the database, never from the client (scenario: client totals cannot override)', async () => {
    const { service } = setup();
    // A malicious client attaches its own prices/totals; the input contract
    // only carries identifiers, so everything else must be ignored.
    const tampered = [
      { productId: 'p1', quantity: 2, baseUnitPriceCents: 1, totalCents: 2, unitPriceCents: 1 },
    ] as unknown as PricingInputLine[];
    const result = await service.calculate(tampered, { now: NOW });
    expect(result.lines[0]!.baseUnitPriceCents).toBe(10_000);
    expect(result.subtotalCents).toBe(20_000);
    expect(result.totalCents).toBe(21_000); // subtotal + shipping, no client input
  });

  it('produces identical totals for identical input (cart/checkout parity)', async () => {
    const { service } = setup({ discount: { discountId: 'd1', name: 'Sale', type: DiscountType.PERCENT, value: 10 } });
    const first = await service.calculate(lines(3), { now: NOW });
    const second = await service.calculate(lines(3), { now: NOW });
    expect(second).toEqual(first);
  });

  it('merges duplicate product rows into a single quantity', async () => {
    const { service } = setup();
    const result = await service.calculate(lines(2, 3), { now: NOW });
    expect(result.lines).toHaveLength(1);
    expect(result.lines[0]!.quantity).toBe(5);
    expect(result.subtotalCents).toBe(50_000);
  });

  it('drops non-positive quantities instead of creating negative totals', async () => {
    const { service } = setup();
    const result = await service.calculate(
      [{ productId: 'p1', quantity: 2 }, { productId: 'p1', quantity: -5 }],
      { now: NOW },
    );
    expect(result.lines[0]!.quantity).toBe(2);
    expect(result.totalCents).toBe(21_000);
  });

  it('rounds percentage discounts to whole piastres', async () => {
    const { service } = setup({
      products: [productRow({ basePriceCents: 33_333 })],
      discount: { discountId: 'd1', name: 'Sale', type: DiscountType.PERCENT, value: 10 },
    });
    const result = await service.calculate(lines(2), { now: NOW });
    // round(33333 * 10 / 100) = 3333 off each unit.
    expect(result.lines[0]!.discountedUnitPriceCents).toBe(30_000);
    expect(result.productDiscountCents).toBe(6_666);
    for (const value of moneyFields(result)) {
      expect(Number.isInteger(value)).toBe(true);
    }
    expect(result.totalCents).toBe(result.subtotalCents - result.discountTotalCents + result.shippingCents);
  });

  it('never lets a fixed discount push a unit price below zero', async () => {
    const { service } = setup({
      discount: { discountId: 'd1', name: 'Over', type: DiscountType.FIXED, value: 25_000 },
    });
    const result = await service.calculate(lines(1), { now: NOW });
    expect(result.lines[0]!.discountedUnitPriceCents).toBe(0);
    expect(result.productDiscountCents).toBe(10_000);
    // Subtotal 10000, shipping 1000, nothing goes negative.
    expect(result.totalCents).toBe(1_000);
  });

  it('validates the coupon against the subtotal left after discounts and offers', async () => {
    const { service, coupons } = setup({
      discount: { discountId: 'd1', name: 'Sale', type: DiscountType.FIXED, value: 1_000 },
      offerDiscountCents: 2_000,
      coupon: { couponId: 'c1', code: 'WELCOME10', type: CouponType.PERCENT, discountCents: 1_000, freeShipping: false },
    });
    await service.calculate(lines(2), { now: NOW, couponCode: 'welcome10' });
    expect(coupons.validate).toHaveBeenCalledTimes(1);
    const [code, ctx] = coupons.validate.mock.calls[0];
    expect(code).toBe('welcome10');
    // 20000 subtotal - 2000 product discount - 2000 offer = 16000 eligible.
    expect(ctx.eligibleSubtotalCents).toBe(16_000);
    expect(ctx.productIds).toEqual(['p1']);
    expect(ctx.categoryIds).toEqual(['c1']);
  });

  it('aborts the whole calculation when a coupon is invalid (no discounted total leaks)', async () => {
    const { service, shipping } = setup({
      couponError: new AppException({
        code: ErrorCodes.COUPON_INVALID,
        message: 'Coupon is not valid',
      }),
    });
    await expect(
      service.calculate(lines(2), { now: NOW, couponCode: 'NOPE' }),
    ).rejects.toBeInstanceOf(AppException);
    // No totals are computed for a cart whose coupon was rejected.
    expect(shipping.resolve).not.toHaveBeenCalled();
  });

  it('does not apply a coupon discount when the code is absent', async () => {
    const { service, coupons } = setup();
    const result = await service.calculate(lines(2), { now: NOW });
    expect(coupons.validate).not.toHaveBeenCalled();
    expect(result.coupon).toBeNull();
    expect(result.couponDiscountCents).toBe(0);
    expect(result.totalCents).toBe(21_000);
  });

  it('clamps the coupon discount so the payable amount never goes negative', async () => {
    const { service } = setup({
      coupon: { couponId: 'c1', code: 'BIG', type: CouponType.FIXED, discountCents: 999_999, freeShipping: false },
    });
    const result = await service.calculate(lines(1), { now: NOW, couponCode: 'BIG' });
    expect(result.discountTotalCents).toBe(10_000);
    expect(result.totalCents).toBe(1_000); // only shipping remains
  });

  it('zeroes shipping for a free-shipping coupon but still charges it otherwise', async () => {
    const withFreeShipping = setup({
      coupon: { couponId: 'c1', code: 'FREESHIP', type: CouponType.FREE_SHIPPING, discountCents: 0, freeShipping: true },
      shippingCents: 3_000,
    });
    const result = await withFreeShipping.service.calculate(lines(1), {
      now: NOW,
      couponCode: 'FREESHIP',
      governorateCode: 'cairo',
    });
    expect(result.shippingCents).toBe(0);
    expect(result.totalCents).toBe(10_000);
    // The zone was still resolved (threshold logic runs before the coupon flag).
    expect(withFreeShipping.shipping.resolve).toHaveBeenCalledWith('cairo', 10_000, undefined);
  });

  it('passes discounts to offers at their post-discount unit price', async () => {
    const { service, offers } = setup({
      discount: { discountId: 'd1', name: 'Sale', type: DiscountType.FIXED, value: 1_500 },
    });
    await service.calculate(lines(2), { now: NOW });
    expect(offers.evaluate.mock.calls[0][0]).toEqual([
      { productId: 'p1', quantity: 2, discountedUnitPriceCents: 8_500 },
    ]);
  });

  it('reports the currency of the priced products', async () => {
    const { service } = setup({ products: [productRow({ currency: 'USD' })] });
    const result = await service.calculate(lines(1), { now: NOW });
    expect(result.currency).toBe('USD');
  });

  it('carries gifts and offer warnings through to the result untouched', async () => {
    const { service } = setup({ gift: true });
    const result = await service.calculate(lines(1), { now: NOW });
    expect(result.gifts).toHaveLength(1);
    // A gift adds no cost.
    expect(result.totalCents).toBe(11_000);
  });

  it('marks non-live products so callers can block checkout', async () => {
    const { service } = setup({ products: [productRow({ status: 'DRAFT' })] });
    const result = await service.calculate(lines(1), { now: NOW });
    expect(result.lines[0]!.isLive).toBe(false);
  });
});

function moneyFields(result: PricingResult): number[] {
  return [
    result.subtotalCents,
    result.productDiscountCents,
    result.offerDiscountCents,
    result.couponDiscountCents,
    result.discountTotalCents,
    result.shippingCents,
    result.totalCents,
    ...result.lines.flatMap((l) => [l.baseUnitPriceCents, l.discountedUnitPriceCents, l.productDiscountCents]),
  ];
}
