/**
 * Abort the run if DATABASE_URL / API targets are not loopback.
 */
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

function assertLoopbackUrl(label, value) {
  if (!value) throw new Error(`${label} is empty`);
  let u;
  try {
    u = new URL(value);
  } catch {
    throw new Error(`${label} is not a URL: ${value}`);
  }
  const host = u.hostname.toLowerCase();
  if (host !== '127.0.0.1' && host !== 'localhost') {
    throw new Error(`REFUSING ${label}: host must be 127.0.0.1/localhost, got ${host}`);
  }
  if (u.port === '3001') {
    throw new Error(`REFUSING ${label}: port 3001 is reserved for a foreign Nest/remote-DB process`);
  }
}

const infraPath = join(root, 'qa', '.infra.json');
if (existsSync(infraPath)) {
  const infra = JSON.parse(readFileSync(infraPath, 'utf8'));
  assertLoopbackUrl('infra.databaseUrl', infra.databaseUrl);
  assertLoopbackUrl('infra.redisUrl', infra.redisUrl);
}

for (const key of ['DATABASE_URL', 'TEST_DATABASE_URL', 'DIRECT_URL', 'REDIS_URL', 'E2E_API_URL', 'STOREFRONT_URL', 'ADMIN_URL']) {
  if (process.env[key]) assertLoopbackUrl(key, process.env[key]);
}

console.log('harness-guard: OK (loopback-only targets)');
