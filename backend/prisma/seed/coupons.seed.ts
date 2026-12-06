import type { SeedClient } from './seed-utils.js';
import { createIfMissing, seedLog } from './seed-utils.js';

/**
 * Demo coupons (create-if-missing on the unique code). Values are integer
 * piastres / percent — interpretation belongs to PricingService, not here.
 */
const COUPONS: Array<{
  code: string;
  type: 'PERCENT' | 'FIXED' | 'FREE_SHIPPING';
  value: number;
  maxDiscountCents: number | null;
  minSubtotalCents: number | null;
  firstOrderOnly: boolean;
}> = [
  { code: 'WELCOME10', type: 'PERCENT', value: 10, maxDiscountCents: 50_000, minSubtotalCents: null, firstOrderOnly: false },
  { code: 'ELIXIR50', type: 'FIXED', value: 5_000, maxDiscountCents: null, minSubtotalCents: 20_000, firstOrderOnly: false },
  { code: 'FREESHIP', type: 'FREE_SHIPPING', value: 0, maxDiscountCents: null, minSubtotalCents: 30_000, firstOrderOnly: true },
];

export async function seedCoupons(client: SeedClient): Promise<void> {
  let created = 0;
  for (const coupon of COUPONS) {
    const outcome = await createIfMissing(
      () => client.coupon.findUnique({ where: { code: coupon.code } }),
      () =>
        client.coupon.create({
          data: {
            code: coupon.code,
            type: coupon.type,
            value: coupon.value,
            maxDiscountCents: coupon.maxDiscountCents,
            minSubtotalCents: coupon.minSubtotalCents,
            firstOrderOnly: coupon.firstOrderOnly,
            startsAt: new Date(),
            endsAt: null,
            isActive: true,
            usageLimit: null,
            perUserLimit: 1,
          },
        }),
    );
    if (outcome === 'created') created += 1;
  }
  seedLog('coupons', `${created}/${COUPONS.length} created`);
}
