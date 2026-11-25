import { Prisma, PrismaClient } from '@prisma/client';
import { seedSettings } from '../../prisma/seed/settings.seed.js';
import { seedShippingZones } from '../../prisma/seed/shipping-zones.seed.js';

/**
 * Database lifecycle for the e2e suite.
 *
 * These tests wipe a database, so the guard rail in `resolveTestDatabaseUrl()`
 * is the most important code in this file: the suite refuses to run at all
 * unless `TEST_DATABASE_URL` is set AND names a throwaway database. The
 * application database (`.env` `DATABASE_URL`, a hosted Supabase instance) is
 * never a valid target, and nothing here falls back to it.
 */

/** A database name is only wiped when the word "test" stands alone in it. */
const TEST_NAME_PATTERN = /(^|[_\-.])test([_\-.]|$)/i;

/**
 * Tables truncated by `resetDatabase()`, read from the client's model registry
 * instead of listed by hand. The hand-written list was a trap: adding a model
 * (AdminNotification) left it out, so its rows survived every "reset" and leaked
 * between suites while the suite still reported a clean database. Order is
 * irrelevant (CASCADE) and every model shares its name with its table, because
 * the schema uses no `@@map` — introduce one and the TRUNCATE fails with
 * "relation ... does not exist", a loud error rather than silent stale rows.
 */
const TEST_TABLES: string[] = Object.values(Prisma.ModelName);

/** host + database only: credentials must never take part in a comparison. */
function locationOf(url: string): string {
  const parsed = new URL(url);
  return `${parsed.host}${parsed.pathname}`;
}

/**
 * Resolves and validates the test database URL. Throws (before any connection
 * is attempted) when the target is missing, ambiguous, or the app database.
 */
export function resolveTestDatabaseUrl(): string {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    throw new Error(
      'TEST_DATABASE_URL is not set. The e2e suite truncates every table, so it ' +
        'needs its own throwaway Postgres database (the name must contain "test"), ' +
        'for example: postgres://postgres:postgres@localhost:5432/exir_test. ' +
        'It is deliberately never inferred from DATABASE_URL.',
    );
  }

  let databaseName: string;
  try {
    databaseName = new URL(url).pathname.replace(/^\//, '');
  } catch {
    throw new Error('TEST_DATABASE_URL is not a valid connection string');
  }
  if (!TEST_NAME_PATTERN.test(databaseName)) {
    throw new Error(
      `Refusing to reset "${databaseName}": TEST_DATABASE_URL must point at a ` +
        `dedicated test database whose name contains "test".`,
    );
  }
  const appUrl = process.env.DATABASE_URL;
  if (appUrl && locationOf(appUrl) === locationOf(url)) {
    throw new Error(
      'TEST_DATABASE_URL points at the application database; e2e tests would destroy real data.',
    );
  }
  return url;
}

/** Standalone client for reset/seed steps (the app has its own instance). */
export function createTestDbClient(url = resolveTestDatabaseUrl()): PrismaClient {
  // The Prisma 6 client constructor accepts only `{ url }` under `datasources`
  // (verified: passing `directUrl` there throws PrismaClientConstructorValidation-
  // Error), so the schema's `directUrl = env("DIRECT_URL")` is pinned through the
  // environment instead. No code path here may reach the application database.
  process.env.DIRECT_URL = url;
  return new PrismaClient({ datasources: { db: { url } } });
}

/** Empties every table and restarts sequences. Runs in one statement. */
export async function resetDatabase(client: PrismaClient): Promise<void> {
  const list = TEST_TABLES.map((table) => `"${table}"`).join(', ');
  await client.$executeRawUnsafe(`TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`);
}

/**
 * Reference data the API needs to answer at all: shipping zones (checkout and
 * pricing resolve a governorate) and settings (order expiry, currency). Both
 * seed modules are the same create-if-missing ones `npm run seed` uses, so the
 * fixtures cannot drift from the real defaults.
 */
export async function seedBaseData(client: PrismaClient): Promise<void> {
  await seedShippingZones(client);
  await seedSettings(client);
}

/** Reset + base seed, the pair every e2e suite calls in `beforeAll`. */
export async function prepareDatabase(client: PrismaClient): Promise<void> {
  await resetDatabase(client);
  await seedBaseData(client);
}
