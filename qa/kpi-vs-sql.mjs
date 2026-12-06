import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(join(root, 'backend', 'package.json'));
const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();
const API = process.env.E2E_API_URL || 'http://127.0.0.1:3000/api/v1';

const login = await fetch(`${API}/auth/login`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', 'x-requested-with': 'XMLHttpRequest' },
  body: JSON.stringify({
    email: 'admin@exir.test',
    password: 'R3-Admin-Passw0rd-NotPlaceholder!',
  }),
}).then((r) => r.json());
const token = login.data?.accessToken || login.data?.tokens?.accessToken;
const kpiRes = await fetch(`${API}/admin/dashboard`, {
  headers: { Authorization: `Bearer ${token}` },
});
const kpi = await kpiRes.json();

const revenue = await p.order.aggregate({
  where: { paymentStatus: 'PAID', status: { not: 'CANCELLED' } },
  _sum: { totalCents: true },
  _count: true,
});
const byStatus = await p.order.groupBy({ by: ['status'], _count: true });
const lowStock = await p.product.count({
  where: { deletedAt: null, availableStock: { lte: 5 }, status: 'LIVE' },
});
const out = {
  at: new Date().toISOString(),
  kpiHttp: kpiRes.status,
  kpi: kpi.data,
  sql: {
    revenuePaidCents: revenue._sum.totalCents,
    paidOrders: revenue._count,
    byStatus,
    lowStock,
  },
};
writeFileSync(join(root, 'qa/evidence/r4/kpi-vs-sql.json'), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2).slice(0, 2000));
await p.$disconnect();
