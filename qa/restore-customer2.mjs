import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const infra = JSON.parse(readFileSync(join(__dirname, '.infra.json'), 'utf8'));
const require = createRequire(join(__dirname, '../backend/package.json'));
const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient({ datasources: { db: { url: infra.databaseUrl } } });
const r = await p.user.updateMany({
  where: { email: 'customer2@exir.test' },
  data: { status: 'ACTIVE' },
});
console.log('restored', r);
await p.$disconnect();
