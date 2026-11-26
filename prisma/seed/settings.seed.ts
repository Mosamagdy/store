import type { Prisma } from '@prisma/client';
import type { SeedClient } from './seed-utils.js';
import { createIfMissing, seedLog } from './seed-utils.js';

/**
 * Default settings (create-if-missing per key): once an admin changes a value
 * through the settings API the seed will never overwrite it again.
 * Keys mirror src/modules/settings/settings.keys.ts — keep both in sync.
 */
const DEFAULTS: Array<{ key: string; value: unknown }> = [
  { key: 'store.name', value: 'Elixir Labs' },
  { key: 'store.currency', value: 'EGP' },
  { key: 'pricing.vatPercent', value: 0 },
  { key: 'shipping.freeShippingThresholdCents', value: 0 },
  { key: 'orders.expiryMinutes', value: 60 },
  { key: 'store.maintenanceMode', value: false },
];

export async function seedSettings(client: SeedClient): Promise<void> {
  let created = 0;
  for (const entry of DEFAULTS) {
    const outcome = await createIfMissing(
      () => client.setting.findUnique({ where: { key: entry.key } }),
      () =>
        // Store the RAW value, not JSON.stringify(value): a stringified
        // boolean would be read back as the string "false", which is
        // truthy (SettingsService.boolean() does Boolean(row.value)).
        client.setting.create({
          data: { key: entry.key, value: entry.value as Prisma.InputJsonValue },
        }),
    );
    if (outcome === 'created') created += 1;
  }
  seedLog('settings', `${created}/${DEFAULTS.length} created`);
}
