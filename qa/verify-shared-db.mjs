/**
 * Prove storefront+admin share backend/.env Postgres (no secrets printed).
 * Usage: node qa/verify-shared-db.mjs
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');
const backendDir = join(root, 'backend');
const require = createRequire(join(backendDir, 'package.json'));

// Load backend/.env without printing values
const envText = readFileSync(join(backendDir, '.env'), 'utf8');
for (const line of envText.split(/\r?\n/)) {
  const m = line.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/);
  if (!m) continue;
  let v = m[2].trim();
  if (
    (v.startsWith('"') && v.endsWith('"')) ||
    (v.startsWith("'") && v.endsWith("'"))
  ) {
    v = v.slice(1, -1);
  }
  if (!process.env[m[1]]) process.env[m[1]] = v;
}

const API = `http://127.0.0.1:${process.env.PORT || 3001}/api/v1`;
const email = `cycle-${Date.now()}@exir.test`;
const password = 'Cycle-Test-Passw0rd!';

function dbHost() {
  try {
    return new URL(process.env.DATABASE_URL).host;
  } catch {
    return 'unparsed';
  }
}

async function req(path, opts = {}) {
  const res = await fetch(`${API}${path}`, {
    ...opts,
    headers: {
      'content-type': 'application/json',
      'x-requested-with': 'XMLHttpRequest',
      ...(opts.headers || {}),
    },
  });
  const text = await res.text();
  let body;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  const data = body && typeof body === 'object' && 'data' in body ? body.data : body;
  return { status: res.status, data, raw: body };
}

const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

const result = {
  at: new Date().toISOString(),
  api: API,
  dbHost: dbHost(),
  portFromEnv: process.env.PORT || null,
  steps: {},
};

try {
  // Storefront .env.local must point at same PORT
  const sfEnvPath = join(root, 'storefront', '.env.local');
  const sfEnv = readFileSync(sfEnvPath, 'utf8').replace(/^\uFEFF/, '');
  const apiLine = sfEnv
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l.startsWith('NEXT_PUBLIC_API_URL='));
  result.storefrontApiUrl = (apiLine || '')
    .slice('NEXT_PUBLIC_API_URL='.length)
    .replace(/^["']|["']$/g, '');
  result.storefrontPointsAtEnvBackend = (result.storefrontApiUrl || '').includes(
    `:${process.env.PORT || 3001}`,
  );
  result.storefrontEnvPath = sfEnvPath;

  const adminEnv = readFileSync(
    join(root, 'admin-Dashboard-store', 'src', 'environments', 'environment.development.ts'),
    'utf8',
  );
  const adminMatch = adminEnv.match(/apiUrl:\s*'([^']+)'/);
  result.adminApiUrl = adminMatch?.[1] || null;
  result.adminPointsAtEnvBackend = (result.adminApiUrl || '').includes(
    `:${process.env.PORT || 3001}`,
  );

  const health = await req('/health');
  result.steps.health = { status: health.status, ok: health.status === 200 };

  const reg = await req('/auth/register', {
    method: 'POST',
    body: JSON.stringify({ email, password, name: 'Cycle Test User' }),
    headers: { Origin: 'http://127.0.0.1:3002' },
  });
  const token =
    reg.data?.accessToken || reg.data?.tokens?.accessToken || null;
  result.steps.register = {
    status: reg.status,
    ok: reg.status === 201 && !!token,
    email,
  };

  const dbUser = await prisma.user.findFirst({
    where: { email },
    select: { id: true, email: true, role: true, isGuest: true },
  });
  result.steps.dbHasRegisteredUser = {
    ok: !!dbUser && dbUser.role === 'CUSTOMER' && dbUser.isGuest === false,
    user: dbUser,
  };

  const ts2 = await prisma.product.findFirst({
    where: { OR: [{ slug: 'ts2' }, { sku: '1236' }], deletedAt: null },
    select: { id: true, slug: true, sku: true, status: true },
  });
  result.steps.dbHasTs2 = { ok: !!ts2 && ts2.status === 'LIVE', product: ts2 };

  const publicTs2 = await req('/products?q=ts2&limit=5');
  const items = Array.isArray(publicTs2.data)
    ? publicTs2.data
    : publicTs2.data?.items || [];
  result.steps.publicCatalogueTs2 = {
    ok: items.some((p) => p.slug === 'ts2' || p.sku === '1236'),
    count: items.length,
  };

  // Admin list visibility = same filter as dashboard (CUSTOMER + not guest)
  const adminVisible = await prisma.user.count({
    where: { email, role: 'CUSTOMER', isGuest: false },
  });
  result.steps.wouldAppearInAdminCustomers = {
    ok: adminVisible === 1,
    note: 'Admin /customers lists role=CUSTOMER and isGuest=false only',
  };

  result.pass =
    result.storefrontPointsAtEnvBackend &&
    result.adminPointsAtEnvBackend &&
    result.steps.health.ok &&
    result.steps.register.ok &&
    result.steps.dbHasRegisteredUser.ok &&
    result.steps.dbHasTs2.ok &&
    result.steps.publicCatalogueTs2.ok &&
    result.steps.wouldAppearInAdminCustomers.ok;
} catch (err) {
  result.pass = false;
  result.error = String(err?.message || err);
} finally {
  await prisma.$disconnect();
}

const evidenceDir = join(__dirname, 'evidence');
mkdirSync(evidenceDir, { recursive: true });
const outPath = join(evidenceDir, 'fin-shared-db-cycle.json');
writeFileSync(outPath, JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));
process.exit(result.pass ? 0 : 1);
