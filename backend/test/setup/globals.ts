/**
 * Jest 30 does not inject the `jest` object into native ESM test modules (only
 * `describe`/`it`/`expect`), while `@types/jest` types it as a global. Bridging
 * it here keeps the suite on the repo's existing `jest.fn()` convention instead
 * of adding an `@jest/globals` import to every spec.
 *
 * Also wires TEST_DATABASE_URL / REDIS_URL from qa/.infra.json when unset so
 * live concurrency suites do not describe.skip (Task 8: zero skipped).
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { jest } from '@jest/globals';

Object.defineProperty(globalThis, 'jest', {
  value: jest,
  writable: true,
  configurable: true,
});

try {
  const infraPath = join(process.cwd(), '..', 'qa', '.infra.json');
  if (existsSync(infraPath)) {
    const infra = JSON.parse(readFileSync(infraPath, 'utf8')) as {
      databaseUrl?: string;
      redisUrl?: string;
    };
    if (!process.env.TEST_DATABASE_URL && infra.databaseUrl) {
      process.env.TEST_DATABASE_URL = infra.databaseUrl;
    }
    if (!process.env.REDIS_URL && infra.redisUrl) {
      process.env.REDIS_URL = infra.redisUrl;
    }
    if (!process.env.DIRECT_URL && infra.databaseUrl) {
      process.env.DIRECT_URL = infra.databaseUrl;
    }
  }
} catch {
  /* harness optional */
}
