import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(join(root, 'backend', 'package.json'));
const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();

const c = await p.coupon.findFirst({ where: { code: 'R3ONCE' } });
console.log('before', c && { id: c.id, usageLimit: c.usageLimit, usedCount: c.usedCount });
if (c) {
  const deleted = await p.couponRedemption.deleteMany({ where: { couponId: c.id } });
  // Also clear couponCode from orders so history does not confuse inspections
  console.log('reset R3ONCE redemptions=', deleted.count);
}
await p.$disconnect();
