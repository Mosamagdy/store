import 'dotenv/config';
import { createSeedClient, seedLog } from './seed-utils.js';
import { seedCategories } from './categories.seed.js';
import { seedProducts } from './products.seed.js';
import { seedDiscountsAndOffers } from './discounts-offers.seed.js';
import { seedCoupons } from './coupons.seed.js';
import { seedShippingZones } from './shipping-zones.seed.js';
import { seedSettings } from './settings.seed.js';
import { seedAdmin } from './admin.seed.js';
import { seedDemoOrders } from './demo-orders.seed.js';

/**
 * Seed entrypoint (`npm run seed`). Safe to re-run: every step is
 * create-if-missing (or an explicit skip) — nothing is ever deleted or
 * overwritten, so existing user/admin data survives repeated runs and this
 * script is never destructive against production.
 */
async function main(): Promise<void> {
  const client = createSeedClient();
  const started = Date.now();
  seedLog('seed', 'starting (DATABASE_URL target — verify before running in prod)');

  try {
    await seedCategories(client);
    await seedProducts(client);
    await seedDiscountsAndOffers(client);
    await seedCoupons(client);
    await seedShippingZones(client);
    await seedSettings(client);
    await seedAdmin(client);
    await seedDemoOrders(client);
    seedLog('seed', `done in ${Date.now() - started}ms`);
  } finally {
    await client.$disconnect();
  }
}

main().catch((err) => {
  console.error('[seed] failed:', err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
