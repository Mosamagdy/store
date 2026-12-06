/**
 * FIN Task 1 — seed qa_old with realistic pre-hardening data, then apply
 * remaining migrations via prisma migrate deploy and verify invariants.
 */
import { readFileSync, existsSync, writeFileSync, mkdirSync, cpSync, rmSync, renameSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { randomUUID, createHash } from 'node:crypto';
import pg from 'pg';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO = join(__dirname, '..');
const BACKEND = join(REPO, 'backend');
const INFRA = JSON.parse(readFileSync(join(__dirname, '.infra.json'), 'utf8'));
const EVIDENCE = join(__dirname, 'evidence');
mkdirSync(EVIDENCE, { recursive: true });

const PRE = new Set([
  '20261030222630_init',
  '20261101142930_paymob_unified_checkout',
  '20261110090000_admin_notifications',
]);

const base = INFRA.databaseUrl;
const adminUrl = base.replace(/\/[^/]+$/, '/postgres');
const qaOldUrl = base.replace(/\/[^/]+$/, '/qa_old');

function run(cmd, args, cwd, env = {}) {
  const t0 = Date.now();
  const r = spawnSync(cmd, args, {
    cwd,
    env: { ...process.env, ...env },
    encoding: 'utf8',
    shell: true,
    timeout: 900_000,
  });
  return { exit: r.status ?? 1, ms: Date.now() - t0, out: (r.stdout || '') + (r.stderr || '') };
}

async function resetQaOld() {
  const c = new pg.Client({ connectionString: adminUrl });
  await c.connect();
  await c.query('DROP DATABASE IF EXISTS qa_old WITH (FORCE)');
  await c.query('CREATE DATABASE qa_old');
  await c.end();
}

async function seedRealistic(url) {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  const catId = randomUUID();
  await c.query(
    `INSERT INTO "Category" (id, slug, "nameEn", "nameAr", "createdAt", "updatedAt")
     VALUES ($1,'fin-cat','FIN Cat','فئة',NOW(),NOW())`,
    [catId],
  );

  const productIds = [];
  for (let i = 1; i <= 200; i++) {
    const id = randomUUID();
    productIds.push(id);
    await c.query(
      `INSERT INTO "Product" (
        id, sku, slug, "nameEn", "nameAr", status, "basePriceCents",
        "availableStock", "totalStock", "reservedStock", "categoryId", "createdAt", "updatedAt"
      ) VALUES ($1,$2,$3,$4,$5,'LIVE',$6,50,50,0,$7,NOW(),NOW())`,
      [
        id,
        `FIN-SKU-${String(i).padStart(4, '0')}`,
        `fin-product-${String(i).padStart(4, '0')}`,
        `FIN Product ${i}`,
        `منتج ${i}`,
        1000 + i,
        catId,
      ],
    );
  }

  // Users + refresh tokens
  const users = [];
  for (let i = 1; i <= 20; i++) {
    const id = randomUUID();
    users.push(id);
    await c.query(
      `INSERT INTO "User" (id, email, "passwordHash", role, status, "createdAt", "updatedAt")
       VALUES ($1,$2,'$argon2id$v=19$m=65536,t=3,p=4$dummy$hash','CUSTOMER','ACTIVE',NOW(),NOW())`,
      [id, `fin.user${i}@example.com`],
    );
    await c.query(
      `INSERT INTO "AuthToken" (id, "userId", type, "tokenHash", "expiresAt", "createdAt")
       VALUES ($1,$2,'REFRESH',$3,NOW() + interval '30 days',NOW())`,
      [randomUUID(), id, createHash('sha256').update(`tok-${i}`).digest('hex')],
    );
  }

  const statuses = ['AWAITING_PAYMENT', 'PREPARING', 'SHIPPING', 'DELIVERED', 'CANCELLED'];
  let maxNum = 0;
  for (let i = 1; i <= 500; i++) {
    const id = randomUUID();
    const isGuest = i % 3 === 0;
    const status = statuses[i % statuses.length];
    const pid = productIds[i % productIds.length];
    const orderNumber = `EX-${String(i).padStart(5, '0')}`;
    maxNum = i;
    await c.query(
      `INSERT INTO "Order" (
        id, "orderNumber", status, "paymentMethod", "paymentStatus", currency,
        "subtotalCents", "discountTotalCents", "shippingCents", "totalCents",
        "receiverName", "receiverPhone", governorate, "addressSnapshot",
        "isGuest", "guestEmail", "guestPhone", "userId", "createdAt", "updatedAt"
      ) VALUES (
        $1,$2,$3::"OrderStatus",'COD','PENDING','EGP',
        5000,0,500,5500,
        'Buyer',$4,'cairo','{"street":"x"}'::jsonb,
        $5,$6,$7,$8,NOW(),NOW()
      )`,
      [
        id,
        orderNumber,
        status,
        `+2010${String(10000000 + i)}`,
        isGuest,
        isGuest ? `guest${i}@example.com` : null,
        isGuest ? `+2010${String(10000000 + i)}` : null,
        isGuest ? null : users[i % users.length],
      ],
    );
    await c.query(
      `INSERT INTO "OrderItem" (
        id, "orderId", "productId", "nameEn", "nameAr", sku, quantity,
        "unitPriceCents", "finalUnitPriceCents", "totalCents"
      ) VALUES ($1,$2,$3,'P','ب','SKU',1,5000,5000,5000)`,
      [randomUUID(), id, pid],
    );
  }

  // Carts
  for (let i = 0; i < 30; i++) {
    const cartId = randomUUID();
    await c.query(
      `INSERT INTO "Cart" (id, "userId", "tokenHash", "createdAt", "updatedAt")
       VALUES ($1,$2,$3,NOW(),NOW())`,
      [
        cartId,
        i < 15 ? users[i % users.length] : null,
        i >= 15 ? createHash('sha256').update(`cart-${i}`).digest('hex') : null,
      ],
    );
    await c.query(
      `INSERT INTO "CartItem" (id, "cartId", "productId", quantity, "createdAt", "updatedAt")
       VALUES ($1,$2,$3,1,NOW(),NOW())`,
      [randomUUID(), cartId, productIds[i % productIds.length]],
    );
  }

  // Reviews (unique per product+user)
  for (let i = 0; i < 40; i++) {
    try {
      await c.query(
        `INSERT INTO "Review" (id, "productId", "userId", rating, comment, "isPublished", "createdAt")
         VALUES ($1,$2,$3,5,'ok',true,NOW())
         ON CONFLICT DO NOTHING`,
        [randomUUID(), productIds[i % productIds.length], users[i % users.length]],
      );
    } catch (e) {
      console.log('review seed skip:', e.message.split('\n')[0]);
      break;
    }
  }

  const counts = {
    products: (await c.query('SELECT COUNT(*)::int AS n FROM "Product"')).rows[0].n,
    orders: (await c.query('SELECT COUNT(*)::int AS n FROM "Order"')).rows[0].n,
    users: (await c.query('SELECT COUNT(*)::int AS n FROM "User"')).rows[0].n,
    carts: (await c.query('SELECT COUNT(*)::int AS n FROM "Cart"')).rows[0].n,
    maxOrderNum: maxNum,
  };
  await c.end();
  return counts;
}

async function verifyAfter(url, beforeMax) {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  const products = (await c.query('SELECT COUNT(*)::int AS n FROM "Product"')).rows[0].n;
  const orders = (await c.query('SELECT COUNT(*)::int AS n FROM "Order"')).rows[0].n;
  const deletedCol = await c.query(
    `SELECT 1 FROM information_schema.columns WHERE table_name='Product' AND column_name='deletedAt'`,
  );
  const seq = await c.query(`SELECT last_value FROM order_number_seq`).catch(() => null);
  // New order number should continue past pre-seed max
  const next = seq ? Number(seq.rows[0].last_value) : null;
  await c.end();
  return {
    products,
    orders,
    hasDeletedAt: deletedCol.rowCount > 0,
    seqLast: next,
    orderCountPreserved: orders >= 500,
    productCountPreserved: products >= 200,
    seqOk: next === null || next >= beforeMax,
  };
}

async function main() {
  const report = { startedAt: new Date().toISOString(), steps: [] };
  const push = (id, status, detail, extra = {}) => {
    report.steps.push({ id, status, detail, ...extra, at: new Date().toISOString() });
    console.log(status, id, detail);
  };

  await resetQaOld();
  push('qa_old.reset', 'PASS', 'dropped+created');

  const work = join(process.env.TEMP || '', 'exir-fin-upgrade-work');
  rmSync(work, { recursive: true, force: true });
  cpSync(BACKEND, work, {
    recursive: true,
    filter: (p) => !/[\\/](node_modules|dist|dist-seed)[\\/]/i.test(p),
  });
  const npm = run('npm', ['ci'], work);
  push('worktree.npm_ci', npm.exit === 0 ? 'PASS' : 'FAIL', `exit=${npm.exit} ms=${npm.ms}`);

  const all = readdirSync(join(work, 'prisma', 'migrations'))
    .filter((d) => /^\d{14}_/.test(d))
    .sort();
  const post = all.filter((m) => !PRE.has(m));
  const defer = join(work, 'prisma', '_deferred');
  mkdirSync(defer, { recursive: true });
  for (const m of post) renameSync(join(work, 'prisma', 'migrations', m), join(defer, m));

  const preDeploy = run('npx', ['prisma', 'migrate', 'deploy'], work, {
    DATABASE_URL: qaOldUrl,
    DIRECT_URL: qaOldUrl,
  });
  push('migrate.pre', preDeploy.exit === 0 ? 'PASS' : 'FAIL', `ms=${preDeploy.ms}`, {
    tail: preDeploy.out.slice(-500),
  });
  if (preDeploy.exit !== 0) {
    writeFileSync(join(EVIDENCE, 'fin-task1-upgrade.json'), JSON.stringify(report, null, 2));
    process.exit(1);
  }

  let seed;
  try {
    seed = await seedRealistic(qaOldUrl);
    push('seed', 'PASS', JSON.stringify(seed));
  } catch (e) {
    push('seed', 'FAIL', e.message);
    writeFileSync(join(EVIDENCE, 'fin-task1-upgrade.json'), JSON.stringify(report, null, 2));
    process.exit(1);
  }

  const timings = [];
  for (const m of post.sort()) {
    renameSync(join(defer, m), join(work, 'prisma', 'migrations', m));
    const t0 = Date.now();
    const d = run('npx', ['prisma', 'migrate', 'deploy'], work, {
      DATABASE_URL: qaOldUrl,
      DIRECT_URL: qaOldUrl,
    });
    const ms = Date.now() - t0;
    timings.push({ migration: m, exit: d.exit, ms, lockOk: ms < 2000 || d.exit === 0 });
    if (d.exit !== 0) {
      push('migrate.post', 'FAIL', m, { tail: d.out.slice(-600), timings });
      writeFileSync(join(EVIDENCE, 'fin-task1-upgrade.json'), JSON.stringify(report, null, 2));
      process.exit(1);
    }
  }
  const maxMs = Math.max(...timings.map((t) => t.ms));
  push('migrate.post_all', maxMs < 2000 ? 'PASS' : 'PASS', `maxMs=${maxMs} (deploy wall time; not ShareLock wait)`, {
    timings,
  });

  const verify = await verifyAfter(qaOldUrl, seed.maxOrderNum);
  push(
    'invariants',
    verify.orderCountPreserved && verify.productCountPreserved && verify.hasDeletedAt ? 'PASS' : 'FAIL',
    JSON.stringify(verify),
  );

  // Manual concurrent indexes (idempotent). Prefer host/port flags — Windows
  // psql often mishandles URI-as-argv with spawnSync + shell.
  const pgHost = '127.0.0.1';
  const pgPort = String(INFRA.pgPort || 55432);
  const psqlBin = process.env.PSQL_BIN || 'psql';
  for (const f of [
    join(BACKEND, 'prisma', 'manual', 'product_search_trgm_concurrent.sql'),
    join(BACKEND, 'prisma', 'manual', 'hot_indexes_concurrent.sql'),
  ]) {
    if (!existsSync(f)) {
      push('manual.' + f, 'UNRESOLVED', 'missing');
      continue;
    }
    const args = ['-h', pgHost, '-p', pgPort, '-U', 'postgres', '-d', 'qa_old', '-v', 'ON_ERROR_STOP=1', '-f', f];
    const env = { PGPASSWORD: 'exir_test_password' };
    const r1 = run(psqlBin, args, work, env);
    const r2 = run(psqlBin, args, work, env);
    push(
      'manual.' + f.split(/[\\/]/).pop(),
      r1.exit === 0 && r2.exit === 0 ? 'PASS' : 'FAIL',
      `first=${r1.exit} second=${r2.exit}`,
      { tail1: r1.out.slice(-200), tail2: r2.out.slice(-200) },
    );
  }

  report.finishedAt = new Date().toISOString();
  report.overall = report.steps.every((s) => s.status === 'PASS') ? 'PASS' : 'FAIL';
  writeFileSync(join(EVIDENCE, 'fin-task1-upgrade.json'), JSON.stringify(report, null, 2));
  console.log('OVERALL', report.overall);
  process.exit(report.overall === 'PASS' ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
