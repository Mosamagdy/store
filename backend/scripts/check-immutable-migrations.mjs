/**
 * Fails CI if an already-committed “immutable” migration SQL file was modified.
 * Digests live in prisma/migrations/IMMUTABLE_MIGRATIONS.sha256.
 */
import { createHash } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const lockPath = join(root, 'prisma', 'migrations', 'IMMUTABLE_MIGRATIONS.sha256');

if (!existsSync(lockPath)) {
  console.error('Missing', lockPath);
  process.exit(1);
}

const lines = readFileSync(lockPath, 'utf8')
  .split(/\r?\n/)
  .map((l) => l.trim())
  .filter((l) => l && !l.startsWith('#'));

let failed = false;
for (const line of lines) {
  const [expected, name] = line.split(/\s+/);
  const file = join(root, 'prisma', 'migrations', name, 'migration.sql');
  if (!existsSync(file)) {
    console.error(`MISSING ${name}/migration.sql`);
    failed = true;
    continue;
  }
  const actual = createHash('sha256').update(readFileSync(file)).digest('hex').toUpperCase();
  if (actual !== expected.toUpperCase()) {
    console.error(`MODIFIED immutable migration ${name}`);
    console.error(`  expected ${expected}`);
    console.error(`  actual   ${actual}`);
    failed = true;
  } else {
    console.log(`OK ${name}`);
  }
}

process.exit(failed ? 1 : 0);
