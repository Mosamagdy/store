import 'dotenv/config';
import { createSeedClient, seedLog } from './seed-utils.js';
import { seedAdmin } from './admin.seed.js';

async function main(): Promise<void> {
  const client = createSeedClient();

  try {
    seedLog('admin-only', 'starting');
    await seedAdmin(client);
    seedLog('admin-only', 'finished');
  } finally {
    await client.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(
    '[admin-only] failed:',
    error instanceof Error ? error.message : error,
  );
  process.exitCode = 1;
});