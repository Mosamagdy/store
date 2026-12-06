import type { SeedClient } from './seed-utils.js';
import { createIfMissing, seedLog } from './seed-utils.js';
import { productIdsBySku } from './products.seed.js';

/**
 * One launch discount (10% on the two promo-flagged products) and one GIFT
 * offer (buy 2 hero figures, get a plush free). All create-if-missing; prices
 * here never bypass PricingService — they are inputs the engine reads.
 */
export async function seedDiscountsAndOffers(client: SeedClient): Promise<void> {
  const ids = await productIdsBySku(client, [
    'EXR-AF-001',
    'EXR-BS-002',
    'EXR-PL-005',
  ]);
  const hero = ids.get('EXR-AF-001');
  const blocks = ids.get('EXR-BS-002');
  const plush = ids.get('EXR-PL-005');

  // --- Discount ----------------------------------------------------------
  if (hero && blocks) {
    const discount = await createIfMissing(
      () => client.discount.findFirst({ where: { name: 'Launch Sale 10%' } }),
      async () => {
        const created = await client.discount.create({
          data: {
            name: 'Launch Sale 10%',
            type: 'PERCENT',
            value: 10,
            startsAt: new Date(),
            endsAt: null,
            isActive: true,
          },
        });
        await client.discountProduct.createMany({
          data: [hero, blocks].map((productId) => ({
            discountId: created.id,
            productId,
          })),
        });
      },
    );
    seedLog('discounts', `Launch Sale 10%: ${discount}`);
  }

  // --- GIFT offer --------------------------------------------------------
  if (hero && plush) {
    const offer = await createIfMissing(
      () => client.offer.findFirst({ where: { name: 'Hero + Free Plush' } }),
      async () => {
        const created = await client.offer.create({
          data: {
            name: 'Hero + Free Plush',
            type: 'GIFT',
            startsAt: new Date(),
            endsAt: null,
            isActive: true,
            priority: 10,
          },
        });
        await client.offerRule.create({
          data: {
            offerId: created.id,
            requiredProductId: hero,
            requiredQuantity: 2,
            giftProductId: plush,
            giftQuantity: 1,
          },
        });
      },
    );
    seedLog('offers', `Hero + Free Plush: ${offer}`);
  }

  // --- BUNDLE_PRICE offer ------------------------------------------------
  if (blocks) {
    const bundle = await createIfMissing(
      () => client.offer.findFirst({ where: { name: 'Blocks 3-Pack Bundle' } }),
      async () => {
        const created = await client.offer.create({
          data: {
            name: 'Blocks 3-Pack Bundle',
            type: 'BUNDLE_PRICE',
            startsAt: new Date(),
            endsAt: null,
            isActive: true,
            priority: 5,
          },
        });
        await client.offerRule.create({
          data: {
            offerId: created.id,
            requiredProductId: blocks,
            requiredQuantity: 3,
            bundlePriceCents: 84_900, // 3 × 320.00 EGP -> 849.00 EGP bundle
          },
        });
      },
    );
    seedLog('offers', `Blocks 3-Pack Bundle: ${bundle}`);
  }
}
