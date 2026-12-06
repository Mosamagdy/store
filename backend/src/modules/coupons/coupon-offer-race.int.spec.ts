/**
 * Integration race: 20 parallel checkouts against usageLimit=1 coupon and
 * maxUses=1 offer. Skips when TEST_DATABASE_URL is unset or does not name a
 * throwaway database containing "test".
 */
import { PrismaClient, CouponType, OfferType, OrderStatus, PaymentMethod } from '@prisma/client';
import { CouponRedemptionService } from './coupon-redemption.service.js';
import { OfferUsageService } from '../offers/offer-usage.service.js';

const TEST_NAME_PATTERN = /(^|[_\-.])test([_\-.]|$)/i;

function resolveRaceDbUrl(): string | null {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) return null;
  try {
    const name = new URL(url).pathname.replace(/^\//, '');
    if (!TEST_NAME_PATTERN.test(name)) return null;
    return url;
  } catch {
    return null;
  }
}

const dbUrl = resolveRaceDbUrl();
const describeRace = dbUrl ? describe : describe.skip;

describeRace('coupon + offer usage race (20 parallel)', () => {
  let prisma: PrismaClient;
  let couponId: string;
  let offerId: string;
  let productId: string;
  let categoryId: string;

  const coupons = new CouponRedemptionService();
  const offers = new OfferUsageService();

  beforeAll(async () => {
    process.env.DIRECT_URL = dbUrl!;
    prisma = new PrismaClient({ datasources: { db: { url: dbUrl! } } });
    await prisma.$connect();

    const cat = await prisma.category.create({
      data: { nameEn: 'Race Cat', nameAr: 'سباق', slug: `race-cat-${Date.now()}` },
    });
    categoryId = cat.id;

    const product = await prisma.product.create({
      data: {
        sku: `RACE-${Date.now()}`,
        nameEn: 'Race Product',
        nameAr: 'منتج',
        slug: `race-prod-${Date.now()}`,
        basePriceCents: 10_000,
        status: 'LIVE',
        categoryId,
        totalStock: 100,
        availableStock: 100,
        reservedStock: 0,
      },
    });
    productId = product.id;

    const coupon = await prisma.coupon.create({
      data: {
        code: `RACE${Date.now()}`,
        type: CouponType.FIXED,
        value: 500,
        startsAt: new Date('2020-01-01'),
        isActive: true,
        usageLimit: 1,
        perUserLimit: null,
      },
    });
    couponId = coupon.id;

    const offer = await prisma.offer.create({
      data: {
        name: 'Race Bundle',
        type: OfferType.BUNDLE_PRICE,
        startsAt: new Date('2020-01-01'),
        isActive: true,
        priority: 1,
        maxUses: 1,
        usedCount: 0,
        rules: {
          create: {
            requiredProductId: productId,
            requiredQuantity: 1,
            bundlePriceCents: 8_000,
          },
        },
      },
    });
    offerId = offer.id;
  }, 60_000);

  afterAll(async () => {
    if (!prisma) return;
    await prisma.offerRedemption.deleteMany({ where: { offerId } }).catch(() => undefined);
    await prisma.couponRedemption.deleteMany({ where: { couponId } }).catch(() => undefined);
    await prisma.order.deleteMany({ where: { couponId } }).catch(() => undefined);
    await prisma.offer.deleteMany({ where: { id: offerId } }).catch(() => undefined);
    await prisma.coupon.deleteMany({ where: { id: couponId } }).catch(() => undefined);
    await prisma.product.deleteMany({ where: { id: productId } }).catch(() => undefined);
    await prisma.category.deleteMany({ where: { id: categoryId } }).catch(() => undefined);
    await prisma.$disconnect();
  });

  it('allows only one of 20 parallel redemptions for usageLimit=1 and maxUses=1', async () => {
    const attempts = 20;
    const results = await Promise.all(
      Array.from({ length: attempts }, (_, i) =>
        prisma.$transaction(async (tx) => {
          const order = await tx.order.create({
            data: {
              orderNumber: `RACE-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 8)}`,
              isGuest: true,
              guestEmail: `race-${i}@example.com`,
              status: OrderStatus.AWAITING_PAYMENT,
              paymentMethod: PaymentMethod.COD,
              paymentStatus: 'PENDING',
              subtotalCents: 10_000,
              discountTotalCents: 2_500,
              shippingCents: 0,
              totalCents: 7_500,
              couponId,
              couponCode: 'RACE',
              appliedOffers: [{ offerId, name: 'Race Bundle', type: 'BUNDLE_PRICE', discountCents: 2_000 }],
              receiverName: `Racer ${i}`,
              receiverPhone: '+201000000000',
              governorate: 'cairo',
              addressSnapshot: { street: 'x' },
            },
          });

          await offers.consume(tx, { orderId: order.id, offerIds: [offerId] });
          await coupons.redeem(tx, {
            couponId,
            orderId: order.id,
            userId: null,
            guestEmail: `race-${i}@example.com`,
            guestPhone: `+2010${String(i).padStart(8, '0')}`,
            amountCents: 500,
          });
          return 'ok' as const;
        }).then(
          () => 'ok' as const,
          () => 'fail' as const,
        ),
      ),
    );

    const wins = results.filter((r) => r === 'ok').length;
    const losses = results.filter((r) => r === 'fail').length;

    expect(wins).toBe(1);
    expect(losses).toBe(attempts - 1);

    const redemptions = await prisma.couponRedemption.count({
      where: { couponId, released: false },
    });
    expect(redemptions).toBe(1);

    const offer = await prisma.offer.findUniqueOrThrow({ where: { id: offerId } });
    expect(offer.usedCount).toBe(1);

    const offerReds = await prisma.offerRedemption.count({
      where: { offerId, released: false },
    });
    expect(offerReds).toBe(1);
  }, 120_000);
});
