import { PrismaClient } from '@prisma/client';

/**
 * Standalone client for the seed run (the Nest app is not involved here).
 * Lifecycle (connect/disconnect) belongs to the seed entrypoint only.
 */
export function createSeedClient(): PrismaClient {
  return new PrismaClient();
}

export type SeedClient = PrismaClient;

export type SeedOutcome = 'created' | 'skipped';

/**
 * The seed-safe write helper — the only write primitive seed modules use.
 *
 * Idempotency contract (the seeded tables have no column to mark row
 * ownership in, so the rule is deliberately conservative):
 *
 *  - row absent -> insert
 *  - row present -> SKIP. Admin edits and pre-existing production rows can
 *    therefore never be overwritten by a re-run.
 *
 * Nothing here ever deletes data, so `npm run seed` is safe to repeat.
 */
export async function createIfMissing(
  exists: () => Promise<unknown>,
  insert: () => Promise<unknown>,
): Promise<SeedOutcome> {
  const existing = await exists();
  if (existing) return 'skipped';
  await insert();
  return 'created';
}

/** Human log line helper so every seed file reports consistently. */
export function seedLog(scope: string, message: string): void {
  console.log(`[seed:${scope}] ${message}`);
}
