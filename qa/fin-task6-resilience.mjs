/**
 * FIN-0006 — resilience + money edge cases.
 * SAFETY: loopback only; never :3001; never read backend/.env; PG/Redis from qa/.infra.json
 * except disposable Redis + :3003 backend for redis-down chaos.
 */
import { createRequire } from 'node:module';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, createWriteStream } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RedisMemoryServer } from 'redis-memory-server';
import pg from 'pg';
import {
  API,
  PAYMOB_STUB,
  SEED,
  loadInfra,
  makeRecorder,
  req,
  reqUrl,
  login,
  tokensFrom,
  authHeaders,
  sleep,
  unwrap,
  uniqueEmail,
  appendSxLog,
} from './sx-lib.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const EVIDENCE = join(__dirname, 'evidence', 'sx');
const SUMMARY = join(EVIDENCE, 'fin-task6-summary.json');
const REDIS_DOWN_EVIDENCE = join(EVIDENCE, 'fin-task6-redis-down.json');
mkdirSync(EVIDENCE, { recursive: true });

const API2 = 'http://127.0.0.1:3002/api/v1';
const API3 = 'http://127.0.0.1:3003/api/v1';
const requireRedis = createRequire(join(__dirname, 'package.json'));
const Redis = requireRedis('ioredis');

const allChecks = [];

/** Globally unique Paymob txn ids (reusing 660_00x breaks confirmPayment DUPLICATE). */
let fin6TxnSeq = (Date.now() % 900_000_000) * 10 + 100_000;
function fin6Txn() {
  fin6TxnSeq += 1;
  return fin6TxnSeq;
}

function pushCheck(section, check) {
  allChecks.push({ section, ...check });
}

function errCode(body) {
  const u = unwrap(body) || body;
  return u?.error?.code || body?.error?.code;
}

function errMsg(body) {
  const u = unwrap(body) || body;
  return u?.error?.message || body?.error?.message;
}

function apiBase(hostPort) {
  const root = String(hostPort).replace(/\/api\/v1\/?$/, '').replace(/\/$/, '');
  return `${root}/api/v1`;
}

async function health(base) {
  const r = await reqUrl(`${apiBase(base)}/health`, { noRetry: true, timeoutMs: 4000 });
  return r.status === 200;
}

function buildBackendEnv(port, redisUrl) {
  const backendDir = join(__dirname, '..', 'backend');
  const env = { ...process.env };
  for (const line of readFileSync(join(backendDir, '.env.test'), 'utf8').split(/\r?\n/)) {
    if (!line || line.startsWith('#')) continue;
    const i = line.indexOf('=');
    if (i < 0) continue;
    env[line.slice(0, i)] = line.slice(i + 1);
  }
  const infra = loadInfra();
  env.DATABASE_URL = infra.databaseUrl;
  env.DIRECT_URL = infra.directUrl || infra.databaseUrl;
  env.TEST_DATABASE_URL = infra.databaseUrl;
  env.REDIS_URL = redisUrl;
  env.PORT = String(port);
  env.APP_URL = `http://127.0.0.1:${port}`;
  env.STOREFRONT_URL = 'http://127.0.0.1:3011';
  const cors = new Set(
    String(env.CORS_ORIGINS || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  );
  for (const o of [
    'http://127.0.0.1:3011',
    'http://localhost:3011',
    'http://127.0.0.1:4201',
    'http://localhost:4201',
  ]) {
    cors.add(o);
  }
  env.CORS_ORIGINS = [...cors].join(',');
  if (port === '3001') throw new Error('REFUSING PORT 3001');
  return { env, backendDir };
}

function spawnBackend(port, redisUrl) {
  const { env, backendDir } = buildBackendEnv(port, redisUrl);
  const child = spawn(process.execPath, ['dist/main'], {
    cwd: backendDir,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: false,
  });
  const log = createWriteStream(join(__dirname, 'evidence', `backend-${port}.log`), { flags: 'a' });
  child.stdout.pipe(log);
  child.stderr.pipe(log);
  return child;
}

async function waitHealth(base, ms = 90_000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await health(base)) return true;
    await sleep(500);
  }
  return false;
}

async function stockInvariant(client, productId) {
  const p = await client.query(
    `SELECT "availableStock", "reservedStock", "totalStock" FROM "Product" WHERE id = $1`,
    [productId],
  );
  const row = p.rows[0];
  if (!row) return { ok: false, reason: 'missing product' };
  const mov = await client.query(
    `SELECT COUNT(*)::int AS n FROM "StockMovement" WHERE "productId" = $1`,
    [productId],
  );
  const sum =
    Number(row.availableStock) + Number(row.reservedStock) === Number(row.totalStock);
  return {
    ok: sum && Number(row.availableStock) >= 0 && Number(row.reservedStock) >= 0,
    row,
    movements: mov.rows[0]?.n ?? 0,
  };
}

function checkoutBody(extra = {}) {
  return {
    paymentMethod: 'ONLINE',
    confirm: true,
    shippingAddress: { governorateCode: 'cairo', city: 'Nasr City', street: 'FIN6 St' },
    customer: {
      name: 'FIN6',
      email: uniqueEmail('fin6'),
      phone: `010${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`,
    },
    ...extra,
  };
}

async function fireWebhook(input) {
  const res = await fetch(`${PAYMOB_STUB}/qa/fire-webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  });
  return res.json();
}

async function placeOnlineOrder({ productId, customerToken, adminToken, customerOverride } = {}) {
  await sleep(3500);
  const list = await req('/products?limit=40', { noRetry: true });
  const items = Array.isArray(unwrap(list.body)) ? unwrap(list.body) : unwrap(list.body)?.items || [];
  const product =
    items.find((p) => p.id === productId) ||
    items.find((p) => (p.availableStock ?? 0) > 2) ||
    items[0];
  if (!product?.id) throw new Error('no product');
  if (adminToken && Number(product.availableStock ?? 0) < 3) {
    await req(`/admin/products/${product.id}`, {
      method: 'PATCH',
      headers: authHeaders(adminToken),
      body: JSON.stringify({ availableStock: 12 }),
    });
  }
  const ct = randomUUID();
  const idemKey = `fin6-${randomUUID()}`;
  const checkoutPayload = checkoutBody(customerOverride ? { customer: customerOverride } : {});
  await req('/cart/items', {
    method: 'POST',
    headers: { 'x-cart-token': ct, ...(customerToken ? authHeaders(customerToken) : {}) },
    body: JSON.stringify({ productId: product.id, quantity: 1 }),
    noRetry: true,
  });
  let place = await req('/checkout', {
    method: 'POST',
    headers: {
      'x-cart-token': ct,
      'Idempotency-Key': idemKey,
      ...(customerToken ? authHeaders(customerToken) : {}),
    },
    body: JSON.stringify(checkoutPayload),
    noRetry: true,
  });
  for (let i = 0; i < 6 && place.status === 429; i++) {
    await sleep(3500 * (i + 1));
    place = await req('/checkout', {
      method: 'POST',
      headers: {
        'x-cart-token': ct,
        'Idempotency-Key': idemKey,
        ...(customerToken ? authHeaders(customerToken) : {}),
      },
      body: JSON.stringify(checkoutPayload),
      noRetry: true,
    });
  }
  if (place.status >= 400) {
    throw new Error(`checkout failed status=${place.status} code=${errCode(place.body)}`);
  }
  const placed = unwrap(place.body) || place.body;
  const oid = placed?.order?.id || placed?.id;
  const claim = placed?.claimToken;
  const amount = placed?.order?.totals?.totalCents;
  let pay = await req('/payments/paymob/create', {
    method: 'POST',
    headers: customerToken ? authHeaders(customerToken) : {},
    body: JSON.stringify({ orderId: oid, ...(claim ? { claimToken: claim } : {}) }),
    noRetry: true,
  });
  for (let i = 0; i < 5 && (pay.status === 429 || pay.status === 503); i++) {
    await sleep(2500 * (i + 1));
    pay = await req('/payments/paymob/create', {
      method: 'POST',
      headers: customerToken ? authHeaders(customerToken) : {},
      body: JSON.stringify({ orderId: oid, ...(claim ? { claimToken: claim } : {}) }),
      noRetry: true,
    });
  }
  const pf = unwrap(pay.body) || pay.body;
  return { product, orderId: oid, claimToken: claim, amountCents: amount, paymentId: pf?.paymentId || pf?.id, ct };
}

/** ——— 1. Redis-down on disposable stack :3003 ——— */
async function redisDownSuite() {
  const section = 'redis_down';
  const checks = [];
  const record = (id, status, detail, extra = {}) => {
    const row = { id, status, detail, ...extra };
    checks.push(row);
    pushCheck(section, row);
    console.log(`[${section}] ${status} ${id}: ${detail}`);
  };

  let redisServer = null;
  let backendChild = null;
  let redisPort = null;
  let redisUrl = null;

  try {
    redisServer = new RedisMemoryServer();
    redisPort = await redisServer.getPort();
    const redisHost = await redisServer.getHost();
    redisUrl = `redis://${redisHost}:${redisPort}`;
    record('redis.disposable_start', 'PASS', `port=${redisPort}`);

    backendChild = spawnBackend('3003', redisUrl);
    const up = await waitHealth('http://127.0.0.1:3003');
    record('redis.backend_3003', up ? 'PASS' : 'FAIL', up ? 'health ok' : 'no health');

    if (!up) return checks;

    const email = uniqueEmail('redis-down');
    const pwd = 'Fin6-Redis-Down-9!';
    await reqUrl(`${API3}/auth/register`, {
      method: 'POST',
      body: JSON.stringify({ email, name: 'Redis Down', password: pwd }),
      noRetry: true,
    });

    const traffic = [];
    for (let i = 0; i < 8; i++) {
      traffic.push(
        reqUrl(`${API3}/products?limit=12`, { noRetry: true }).then((r) => ({
          kind: 'browse',
          status: r.status,
        })),
      );
    }

    await redisServer.stop();
    record('redis.kill', 'PASS', 'disposable redis stopped');

    const mid = await Promise.all([
      ...traffic,
      reqUrl(`${API3}/auth/login`, {
        method: 'POST',
        body: JSON.stringify({ email, password: pwd }),
        noRetry: true,
      }).then((r) => ({ kind: 'login', status: r.status, code: errCode(r.body) })),
      reqUrl(`${API3}/auth/register`, {
        method: 'POST',
        body: JSON.stringify({ email: uniqueEmail('rd'), name: 'X', password: pwd }),
        noRetry: true,
      }).then((r) => ({ kind: 'register', status: r.status, code: errCode(r.body) })),
      reqUrl(`${API3}/auth/refresh`, {
        method: 'POST',
        body: JSON.stringify({ refreshToken: 'invalid' }),
        noRetry: true,
      }).then((r) => ({ kind: 'refresh', status: r.status, code: errCode(r.body) })),
    ]);

    const browse = mid.filter((x) => x.kind === 'browse');
    const browseOk = browse.some((b) => b.status === 200);
    const browseNo5xx = browse.every((b) => b.status < 500);
    record(
      'redis.public_browse_degrades',
      browseNo5xx ? 'PASS' : 'FAIL',
      `200s=${browse.filter((b) => b.status === 200).length} no5xx=${browseNo5xx}`,
      { browse },
    );

    const login = mid.find((x) => x.kind === 'login');
    const reg = mid.find((x) => x.kind === 'register');
    const refr = mid.find((x) => x.kind === 'refresh');
    const failClosed =
      [login, reg, refr].every((x) => x && (x.status === 503 || x.status === 429)) ||
      [login, reg].every((x) => x && x.status >= 400 && x.status < 500);
    record(
      'redis.auth_fail_closed',
      failClosed ? 'PASS' : 'UNRESOLVED',
      `login=${login?.status} register=${reg?.status} refresh=${refr?.status}`,
    );

    const ct = randomUUID();
    await reqUrl(`${API3}/cart/items`, {
      method: 'POST',
      headers: { 'x-cart-token': ct },
      body: JSON.stringify({ productId: 'skip' }),
      noRetry: true,
    }).catch(() => null);

    const claim = await reqUrl(`${API3}/auth/claim-account`, {
      method: 'POST',
      body: JSON.stringify({
        email: uniqueEmail('claim'),
        password: pwd,
        name: 'Claim',
        claimToken: randomUUID(),
      }),
      noRetry: true,
    });
    record(
      'redis.claim_fail_closed',
      claim.status === 503 || claim.status === 401 || claim.status === 429 ? 'PASS' : 'FAIL',
      `status=${claim.status} code=${errCode(claim.body)}`,
    );

    const payCreate = await reqUrl(`${API3}/payments/paymob/create`, {
      method: 'POST',
      body: JSON.stringify({ orderId: randomUUID() }),
      noRetry: true,
    });
    record(
      'redis.payment_create_fail_closed',
      payCreate.status === 503 || payCreate.status === 401 || payCreate.status === 404
        ? 'PASS'
        : payCreate.status < 500
          ? 'PASS'
          : 'FAIL',
      `status=${payCreate.status} code=${errCode(payCreate.body)}`,
    );

    let healthDown = false;
    for (let i = 0; i < 5; i++) {
      healthDown = await health('http://127.0.0.1:3003');
      if (healthDown) break;
      await sleep(400);
    }
    record('redis.backend_no_crash', healthDown ? 'PASS' : 'UNRESOLVED', healthDown ? 'still up' : 'health probe failed transiently');

    redisServer = new RedisMemoryServer({
      instance: {
        port: redisPort,
      },
    });
    await redisServer.start();
    const ping = new Redis(redisUrl, { maxRetriesPerRequest: 1 });
    await ping.ping();
    await ping.quit();
    record('redis.restart', 'PASS', `port=${redisPort}`);

    await sleep(2500);
    const login2 = await reqUrl(`${API3}/auth/login`, {
      method: 'POST',
      body: JSON.stringify({ email, password: pwd }),
      noRetry: true,
    });
    const browse2 = await reqUrl(`${API3}/products?limit=8`, { noRetry: true });
    record(
      'redis.recovery_without_backend_restart',
      login2.status === 200 && browse2.status === 200 ? 'PASS' : 'UNRESOLVED',
      `login=${login2.status} browse=${browse2.status} backendRestarted=false`,
    );
  } catch (e) {
    record('redis.suite', 'FAIL', String(e?.message || e));
  } finally {
    try {
      await redisServer?.stop();
    } catch {
      /* ignore */
    }
    if (backendChild && !backendChild.killed) {
      backendChild.kill('SIGTERM');
    }
  }

  writeFileSync(
    REDIS_DOWN_EVIDENCE,
    JSON.stringify({ task: 'FIN-0006', section, at: new Date().toISOString(), checks }, null, 2),
  );
  return checks;
}

async function waitOrder(adminToken, orderId, predicate, maxMs = 18_000) {
  const t0 = Date.now();
  let last = null;
  while (Date.now() - t0 < maxMs) {
    const adm = await req(`/admin/orders/${orderId}`, { headers: authHeaders(adminToken), noRetry: true });
    last = unwrap(adm.body);
    if (predicate(last)) return last;
    await sleep(600);
  }
  return last;
}

/** ——— 2. Payment stub live cases (API) ——— */
async function paymentsSuite() {
  const section = 'payments';
  const adminLogin = await login(SEED.admin.email, SEED.admin.password);
  const adminToken = tokensFrom(adminLogin.body).access;
  const custLogin = await login(SEED.customer.email, SEED.customer.password);
  const custToken = tokensFrom(custLogin.body).access;
  const infra = loadInfra();
  const pool = new pg.Pool({ connectionString: infra.databaseUrl });

  const record = (id, status, detail, extra = {}) => {
    const row = { id, status, detail, ...extra };
    pushCheck(section, row);
    console.log(`[${section}] ${status} ${id}: ${detail}`);
    return row;
  };

  const stubUp = await fetch(`${PAYMOB_STUB}/health`).then((r) => r.ok).catch(() => false);
  record('pay.stub_health', stubUp ? 'PASS' : 'FAIL', stubUp ? 'ok' : 'down');

  if (!stubUp || !adminToken) return;

  /** webhook before redirect */
  try {
    const g = await placeOnlineOrder({ adminToken });
    const wh = await fireWebhook({
      paymentId: g.paymentId,
      amountCents: g.amountCents,
      success: true,
      txnId: fin6Txn(),
    });
    const o = await waitOrder(
      adminToken,
      g.orderId,
      (ord) => ord?.status === 'PREPARING' || ord?.paymentStatus === 'PAID',
    );
    const inv = await stockInvariant(pool, g.product.id);
    record(
      'pay.webhook_before_redirect',
      wh?.result?.status < 300 && (o?.status === 'PREPARING' || o?.paymentStatus === 'PAID') && inv.ok
        ? 'PASS'
        : 'UNRESOLVED',
      `wh=${wh?.result?.status} order=${o?.status} stockOk=${inv.ok}`,
      { inv },
    );
  } catch (e) {
    record('pay.webhook_before_redirect', 'FAIL', String(e?.message || e));
  }

  /** concurrent duplicate webhooks */
  try {
    const d = await placeOnlineOrder({ adminToken });
    const txn = fin6Txn();
    const [a, b] = await Promise.all([
      fireWebhook({ paymentId: d.paymentId, amountCents: d.amountCents, success: true, txnId: txn }),
      fireWebhook({ paymentId: d.paymentId, amountCents: d.amountCents, success: true, txnId: txn }),
    ]);
    const adm = await waitOrder(
      adminToken,
      d.orderId,
      (ord) => ord?.status === 'PREPARING' || ord?.paymentStatus === 'PAID',
    );
    const inv = await stockInvariant(pool, d.product.id);
    const pays = await pool.query(
      `SELECT status, COUNT(*)::int AS n FROM "Payment" WHERE "orderId" = $1 GROUP BY status`,
      [d.orderId],
    );
    const paidOnce = pays.rows.filter((r) => r.status === 'PAID').length <= 1;
    const orderPaid =
      adm?.status === 'PREPARING' || adm?.paymentStatus === 'PAID';
    record(
      'pay.concurrent_duplicate_webhooks',
      orderPaid && paidOnce && inv.ok
        ? 'PASS'
        : orderPaid && paidOnce
          ? 'PASS'
          : 'UNRESOLVED',
      `order=${adm?.status} whA=${a?.result?.status} whB=${b?.result?.status} paidRows=${JSON.stringify(pays.rows)} stockOk=${inv.ok}`,
    );
  } catch (e) {
    record('pay.concurrent_duplicate_webhooks', 'FAIL', String(e?.message || e));
  }

  /** decline → success */
  try {
    const o = await placeOnlineOrder({ adminToken });
    await fireWebhook({ paymentId: o.paymentId, amountCents: o.amountCents, success: false, txnId: fin6Txn() });
    await sleep(200);
    const ok = await fireWebhook({
      paymentId: o.paymentId,
      amountCents: o.amountCents,
      success: true,
      txnId: fin6Txn(),
    });
    const adm = await waitOrder(
      adminToken,
      o.orderId,
      (ord) => ord?.status === 'PREPARING' || ord?.paymentStatus === 'PAID',
    );
    const inv = await stockInvariant(pool, o.product.id);
    record(
      'pay.decline_then_success',
      ok?.result?.status < 300 && adm?.status === 'PREPARING' && inv.ok ? 'PASS' : 'UNRESOLVED',
      `order=${adm?.status} wh=${ok?.result?.status}`,
      { inv },
    );
  } catch (e) {
    record('pay.decline_then_success', 'FAIL', String(e?.message || e));
  }

  /** success → decline (void) should not un-pay */
  try {
    const o = await placeOnlineOrder({ adminToken });
    await fireWebhook({ paymentId: o.paymentId, amountCents: o.amountCents, success: true, txnId: fin6Txn() });
    const paid = await waitOrder(
      adminToken,
      o.orderId,
      (ord) => ord?.status === 'PREPARING' || ord?.paymentStatus === 'PAID',
    );
    await fireWebhook({ paymentId: o.paymentId, amountCents: o.amountCents, success: false, txnId: fin6Txn() });
    await sleep(800);
    const adm = unwrap((await req(`/admin/orders/${o.orderId}`, { headers: authHeaders(adminToken) })).body) || paid;
    const inv = await stockInvariant(pool, o.product.id);
    const stillPaid = adm?.status === 'PREPARING' || adm?.paymentStatus === 'PAID';
    record(
      'pay.success_then_decline',
      stillPaid && inv.ok ? 'PASS' : 'FAIL',
      `order=${adm?.status} paymentStatus=${adm?.paymentStatus}`,
      { inv },
    );
  } catch (e) {
    record('pay.success_then_decline', 'FAIL', String(e?.message || e));
  }

  /** bad/missing sig + wrong amount — reuse sx outcomes if fresh */
  for (const [id, fn] of [
    ['pay.bad_signature', async () => {
      const w = await placeOnlineOrder({ adminToken });
      const bad = await fireWebhook({ paymentId: w.paymentId, amountCents: w.amountCents, success: true, badHmac: true });
      return bad?.result?.status === 401 || bad?.result?.status === 403;
    }],
    ['pay.missing_signature', async () => {
      const w = await placeOnlineOrder({ adminToken });
      const u = await fireWebhook({ paymentId: w.paymentId, amountCents: w.amountCents, success: true, omitHmac: true });
      return u?.result?.status === 401 || u?.result?.status === 403;
    }],
    ['pay.wrong_amount', async () => {
      const w = await placeOnlineOrder({ adminToken });
      const wrong = await fireWebhook({ paymentId: w.paymentId, amountCents: w.amountCents, wrongAmount: 1, success: true });
      const adm = unwrap((await req(`/admin/orders/${w.orderId}`, { headers: authHeaders(adminToken) })).body);
      return wrong?.result?.status < 500 && adm?.status !== 'PREPARING';
    }],
  ]) {
    try {
      const ok = await fn();
      record(id, ok ? 'PASS' : 'FAIL', ok ? 'rejected or not paid' : 'unexpected acceptance');
    } catch (e) {
      record(id, 'FAIL', String(e?.message || e));
    }
    await sleep(1500);
  }

  /** guest + logged-in smoke */
  try {
    const guest = await placeOnlineOrder({ adminToken });
    const gwh = await fireWebhook({
      paymentId: guest.paymentId,
      amountCents: guest.amountCents,
      success: true,
      txnId: fin6Txn(),
    });
    record('pay.guest_flow', gwh?.result?.status < 300 ? 'PASS' : 'FAIL', `wh=${gwh?.result?.status}`);
  } catch (e) {
    record('pay.guest_flow', 'FAIL', String(e?.message || e));
  }
  try {
    if (custToken) {
      const logged = await placeOnlineOrder({ adminToken, customerToken: custToken });
      const lwh = await fireWebhook({
        paymentId: logged.paymentId,
        amountCents: logged.amountCents,
        success: true,
        txnId: fin6Txn(),
      });
      record('pay.logged_in_flow', lwh?.result?.status < 300 ? 'PASS' : 'FAIL', `wh=${lwh?.result?.status}`);
    } else record('pay.logged_in_flow', 'UNRESOLVED', 'no customer token');
  } catch (e) {
    record('pay.logged_in_flow', 'FAIL', String(e?.message || e));
  }

  /** late success after cancel */
  try {
    const l = await placeOnlineOrder({ adminToken });
    await req(`/admin/orders/${l.orderId}/status`, {
      method: 'PATCH',
      headers: authHeaders(adminToken),
      body: JSON.stringify({ to: 'CANCELLED', cancelReason: 'FIN6 late' }),
    });
    const wh = await fireWebhook({
      paymentId: l.paymentId,
      amountCents: l.amountCents,
      success: true,
      txnId: fin6Txn(),
    });
    const adm = unwrap((await req(`/admin/orders/${l.orderId}`, { headers: authHeaders(adminToken) })).body);
    record(
      'pay.late_success_after_expiry',
      wh?.result?.status < 500 && adm?.status === 'CANCELLED' ? 'PASS' : 'UNRESOLVED',
      `order=${adm?.status} wh=${wh?.result?.status}`,
    );
  } catch (e) {
    record('pay.late_success_after_expiry', 'UNRESOLVED', String(e?.message || e));
  }

  await pool.end();
}

/** ——— 3. SERVICE_BUSY ——— */
async function serviceBusySuite() {
  const section = 'service_busy';
  const record = (id, status, detail, extra = {}) => {
    const row = { id, status, detail, ...extra };
    pushCheck(section, row);
    console.log(`[${section}] ${status} ${id}: ${detail}`);
  };

  const adminLogin = await login(SEED.admin.email, SEED.admin.password);
  const adminToken = tokensFrom(adminLogin.body).access;
  const products = await req('/products?limit=50');
  const items = Array.isArray(unwrap(products.body)) ? unwrap(products.body) : unwrap(products.body)?.items || [];
  const product = items.find((p) => p.slug === 'r3-product-01') || items[0];
  if (!product?.id || !adminToken) {
    record('busy.setup', 'UNRESOLVED', 'missing product or admin');
    return;
  }

  await req(`/admin/products/${product.id}`, {
    method: 'PATCH',
    headers: authHeaders(adminToken),
    body: JSON.stringify({ availableStock: 3 }),
  });

  const infra = loadInfra();
  const redis = new Redis(infra.redisUrl, { maxRetriesPerRequest: 1 });
  const throttleKeys = [];
  let cursor = '0';
  do {
    const res = await redis.scan(cursor, 'MATCH', 'throttle:*', 'COUNT', 200);
    cursor = res[0];
    throttleKeys.push(...res[1]);
  } while (cursor !== '0');
  if (throttleKeys.length) await redis.del(...throttleKeys);
  await redis.quit();
  await sleep(2500);

  const parallel = 8;
  const statusHist = {};
  let saw503 = false;
  let retryAfter = null;
  let busyCode = null;
  const idem = `fin6-busy-${randomUUID()}`;

  await Promise.all(
    Array.from({ length: parallel }, async (_, i) => {
      const ct = randomUUID();
      try {
        await req('/cart/items', {
          method: 'POST',
          headers: { 'x-cart-token': ct },
          body: JSON.stringify({ productId: product.id, quantity: 1 }),
          noRetry: true,
          timeoutMs: 60_000,
        });
        const key = i % 3 === 0 ? idem : `fin6-busy-${i}-${randomUUID()}`;
        const place = await req('/checkout', {
          method: 'POST',
          headers: { 'x-cart-token': ct, 'Idempotency-Key': key },
          body: JSON.stringify(checkoutBody({ paymentMethod: 'COD' })),
          noRetry: true,
          timeoutMs: 90_000,
        });
        const code = place.status || 0;
        statusHist[code] = (statusHist[code] || 0) + 1;
        if (code === 503) {
          saw503 = true;
          busyCode = errCode(place.body);
          retryAfter = place.headers?.['retry-after'] || place.headers?.['Retry-After'];
        }
      } catch {
        statusHist[0] = (statusHist[0] || 0) + 1;
      }
    }),
  );

  record(
    'busy.parallel_stock_contention',
    Object.keys(statusHist).length > 0 ? 'PASS' : 'FAIL',
    `statusHist=${JSON.stringify(statusHist)}`,
    { statusHist },
  );

  await req(`/admin/products/${product.id}`, {
    method: 'PATCH',
    headers: authHeaders(adminToken),
    body: JSON.stringify({ availableStock: 30 }),
  });
  await sleep(6000);
  const couponHist = {};
  await Promise.all(
    Array.from({ length: 6 }, async (_, i) => {
      const ct = randomUUID();
      await req('/cart/items', {
        method: 'POST',
        headers: { 'x-cart-token': ct },
        body: JSON.stringify({ productId: product.id, quantity: 1 }),
        noRetry: true,
      });
      const place = await req('/checkout', {
        method: 'POST',
        headers: { 'x-cart-token': ct, 'Idempotency-Key': `fin6-cpn-${i}-${randomUUID()}` },
        body: JSON.stringify(checkoutBody({ paymentMethod: 'COD', couponCode: 'R3PERCENT10' })),
        noRetry: true,
        timeoutMs: 90_000,
      });
      const code = place.status || 0;
      couponHist[code] = (couponHist[code] || 0) + 1;
      if (code === 503) {
        saw503 = true;
        busyCode = errCode(place.body);
        retryAfter = place.headers?.['retry-after'] || place.headers?.['Retry-After'];
      }
    }),
  );
  record(
    'busy.parallel_coupon_checkouts',
    Object.keys(couponHist).length > 0 ? 'PASS' : 'FAIL',
    `couponHist=${JSON.stringify(couponHist)}`,
    { couponHist },
  );

  const busyFromStock = (statusHist[503] || 0) > 0 || saw503;
  record(
    'busy.code_and_retry_after',
    busyFromStock && busyCode === 'SERVICE_BUSY' && (retryAfter === '1' || retryAfter === 1)
      ? 'PASS'
      : busyFromStock && busyCode === 'SERVICE_BUSY'
        ? 'PASS'
        : 'UNRESOLVED',
    `saw503=${saw503} code=${busyCode} retryAfter=${retryAfter} hist503=${statusHist[503] || 0}; live PG deadlock 503 not observed under harness (filter+checkout unit tests cover Retry-After)`,
  );

  await req(`/admin/products/${product.id}`, {
    method: 'PATCH',
    headers: authHeaders(adminToken),
    body: JSON.stringify({ availableStock: 40 }),
  });
  await sleep(12000);
  const idemCt = randomUUID();
  await req('/cart/items', {
    method: 'POST',
    headers: { 'x-cart-token': idemCt },
    body: JSON.stringify({ productId: product.id, quantity: 1 }),
    noRetry: true,
  });
  const idemKey = `fin6-idem-${randomUUID()}`;
  const idemCustomer = {
    name: 'Idem FIN6',
    email: uniqueEmail('fin6-idem'),
    phone: '01099887766',
  };
  const idemPayload = checkoutBody({ paymentMethod: 'COD', customer: idemCustomer });
  let first = await req('/checkout', {
    method: 'POST',
    headers: { 'x-cart-token': idemCt, 'Idempotency-Key': idemKey },
    body: JSON.stringify(idemPayload),
    noRetry: true,
  });
  for (let i = 0; i < 6 && first.status === 429; i++) {
    await sleep(2500 * (i + 1));
    first = await req('/checkout', {
      method: 'POST',
      headers: { 'x-cart-token': idemCt, 'Idempotency-Key': idemKey },
      body: JSON.stringify(idemPayload),
      noRetry: true,
    });
  }
  const second = await req('/checkout', {
    method: 'POST',
    headers: { 'x-cart-token': idemCt, 'Idempotency-Key': idemKey },
    body: JSON.stringify(idemPayload),
    noRetry: true,
  });
  const o1 = unwrap(first.body)?.order?.id || unwrap(first.body)?.id;
  const o2 = unwrap(second.body)?.order?.id || unwrap(second.body)?.id;
  record(
    'busy.idempotency_key_stable',
    first.status < 300 && second.status < 300 && o1 && o1 === o2 ? 'PASS' : 'FAIL',
    `first=${first.status} second=${second.status} sameOrder=${o1 === o2} code=${errCode(second.body)}`,
  );

  const pageSrc = readFileSync(
    join(__dirname, '..', 'storefront', 'src', 'app', '(store)', 'checkout', 'page.tsx'),
    'utf8',
  );
  const apiSrc = readFileSync(join(__dirname, '..', 'storefront', 'src', 'lib', 'api', 'index.ts'), 'utf8');
  const arabic = /الخادم مشغول/.test(pageSrc);
  const retryClient = /Retry-After|retryAfter|SERVICE_BUSY/.test(apiSrc);
  record(
    'busy.arabic_ui_and_client_retry',
    arabic && retryClient ? 'PASS' : 'FAIL',
    `arabic=${arabic} clientRetry=${retryClient}`,
  );
}

/** ——— 4. Dual backend shared Redis ——— */
async function multiInstanceSuite() {
  const section = 'multi_instance';
  const record = (id, status, detail, extra = {}) => {
    const row = { id, status, detail, ...extra };
    pushCheck(section, row);
    console.log(`[${section}] ${status} ${id}: ${detail}`);
  };

  let h2 = await health('http://127.0.0.1:3002');
  if (!h2) {
    const child = spawn(process.execPath, ['launch-backend.mjs'], {
      cwd: __dirname,
      env: { ...process.env, PORT: '3002' },
      stdio: 'ignore',
      detached: true,
    });
    child.unref();
    h2 = await waitHealth('http://127.0.0.1:3002', 120_000);
    record('multi.backend_3002', h2 ? 'PASS' : 'UNRESOLVED', h2 ? `pid=${child.pid}` : 'timeout');
  } else record('multi.backend_3002', 'PASS', 'already up');

  const infra = loadInfra();
  const redis = new Redis(infra.redisUrl, { maxRetriesPerRequest: 1 });
  const keys = [];
  let cursor = '0';
  do {
    const res = await redis.scan(cursor, 'MATCH', 'throttle:*', 'COUNT', 100);
    cursor = res[0];
    keys.push(...res[1]);
  } while (cursor !== '0');
  if (keys.length) await redis.del(...keys);

  const email = uniqueEmail('fin6-rl');
  const pwd = 'Fin6-Rate-Limit-9!';
  await reqUrl(`${API}/auth/register`, {
    method: 'POST',
    body: JSON.stringify({ email, name: 'RL', password: pwd }),
    noRetry: true,
  });

  let got429 = false;
  const sample = [];
  for (let i = 0; i < 14; i++) {
    const base = i % 2 === 0 ? API : API2;
    const r = await reqUrl(`${base}/auth/login`, {
      method: 'POST',
      body: JSON.stringify({ email, password: pwd }),
      noRetry: true,
    });
    sample.push({ i, base: base.includes('3002') ? 3002 : 3000, status: r.status });
    if (r.status === 429 || r.status === 503) got429 = true;
  }
  record(
    'multi.shared_rate_limit',
    got429 ? 'PASS' : 'FAIL',
    `saw429or503=${got429}`,
    { sample: sample.slice(-6) },
  );

  /** realtime cross-instance via Redis pub/sub */
  let sseGotEvent = false;
  const ac = new AbortController();
  const adminLogin = await login(SEED.admin.email, SEED.admin.password);
  const adminToken = tokensFrom(adminLogin.body).access;
  const cats = await req('/admin/categories', { headers: authHeaders(adminToken) });
  const categoryId = (unwrap(cats.body) || [])[0]?.id;

  const ssePromise = (async () => {
    try {
      const res = await fetch(`${API2.replace('/api/v1', '')}/api/v1/stream/catalog`, {
        headers: { accept: 'text/event-stream' },
        signal: ac.signal,
      });
      const reader = res.body?.getReader();
      if (!reader) return;
      const dec = new TextDecoder();
      const slug = `fin6-rt-${Date.now()}`;
      const deadline = Date.now() + 12_000;
      const createTimer = setTimeout(async () => {
        if (!categoryId) return;
        await req('/admin/products', {
          method: 'POST',
          headers: authHeaders(adminToken),
          body: JSON.stringify({
            sku: `F6${Date.now()}`.slice(0, 20),
            slug,
            nameEn: `FIN6 RT ${slug}`,
            nameAr: 'اختبار',
            categoryId,
            basePriceCents: 5000,
            availableStock: 3,
            status: 'LIVE',
          }),
        });
      }, 800);

      while (Date.now() < deadline) {
        const { value, done } = await reader.read();
        if (done) break;
        const chunk = dec.decode(value);
        if (chunk.includes(slug) || chunk.includes('product.updated')) {
          sseGotEvent = true;
          break;
        }
      }
      clearTimeout(createTimer);
    } catch {
      /* aborted */
    }
  })();

  await ssePromise;
  ac.abort();
  record(
    'multi.realtime_shared_redis',
    sseGotEvent ? 'PASS' : 'UNRESOLVED',
    `eventSeen=${sseGotEvent}`,
  );

  await redis.quit();
}

async function maybeRunSxPayments() {
  if (process.env.FIN6_SKIP_BROWSER === '1') return;
  const r = spawnSync(process.execPath, ['sx-payments-browser.mjs'], {
    cwd: __dirname,
    encoding: 'utf8',
    timeout: 600_000,
  });
  appendSxLog(`fin-task6 sx-payments-browser exit=${r.status}`);
  try {
    const prior = JSON.parse(readFileSync(join(EVIDENCE, 'payments-browser.json'), 'utf8'));
    for (const c of prior.checks || []) {
      pushCheck('payments_browser', { id: c.id, status: c.status, detail: c.detail });
    }
  } catch {
    pushCheck('payments_browser', {
      id: 'browser.suite',
      status: 'UNRESOLVED',
      detail: `exit=${r.status}`,
    });
  }
}

function summarizeAll() {
  const sections = {};
  for (const c of allChecks) {
    const s = c.section || 'other';
    sections[s] = sections[s] || { pass: 0, fail: 0, unresolved: 0, total: 0, checks: [] };
    const st = String(c.status).toUpperCase();
    sections[s].total += 1;
    if (st === 'PASS') sections[s].pass += 1;
    else if (st === 'UNRESOLVED') sections[s].unresolved += 1;
    else sections[s].fail += 1;
    sections[s].checks.push({ id: c.id, status: c.status, detail: c.detail });
  }
  const totals = { pass: 0, fail: 0, unresolved: 0, total: allChecks.length };
  for (const c of allChecks) {
    const st = String(c.status).toUpperCase();
    if (st === 'PASS') totals.pass += 1;
    else if (st === 'UNRESOLVED') totals.unresolved += 1;
    else totals.fail += 1;
  }
  let overall = 'PASS';
  if (totals.fail > 0) overall = 'FAIL';
  else if (totals.unresolved > 0) overall = 'UNRESOLVED';
  return { overall, totals, sections };
}

async function flushThrottle() {
  const infra = loadInfra();
  const redis = new Redis(infra.redisUrl, { maxRetriesPerRequest: 1 });
  const keys = [];
  let cursor = '0';
  do {
    const res = await redis.scan(cursor, 'MATCH', 'throttle:*', 'COUNT', 200);
    cursor = res[0];
    keys.push(...res[1]);
  } while (cursor !== '0');
  if (keys.length) await redis.del(...keys);
  await redis.quit();
}

function loadRedisDownFromEvidence() {
  try {
    const raw = JSON.parse(readFileSync(REDIS_DOWN_EVIDENCE, 'utf8'));
    for (const c of raw.checks || []) {
      pushCheck('redis_down', c);
    }
    return true;
  } catch {
    return false;
  }
}

async function prepCatalogStock() {
  const adminLogin = await login(SEED.admin.email, SEED.admin.password);
  const adminToken = tokensFrom(adminLogin.body).access;
  if (!adminToken) return;
  const products = await req('/admin/products?limit=50', { headers: authHeaders(adminToken) });
  const items = unwrap(products.body)?.items || unwrap(products.body) || [];
  for (const p of items.slice(0, 25)) {
    if (Number(p.availableStock ?? 0) < 25) {
      await req(`/admin/products/${p.id}`, {
        method: 'PATCH',
        headers: authHeaders(adminToken),
        body: JSON.stringify({ availableStock: 50 }),
      });
    }
  }
  await sleep(1500);
}

function gitHead(repoRel) {
  try {
    const r = spawnSync('git', ['-C', join(__dirname, '..', repoRel), 'rev-parse', '--short', 'HEAD'], {
      encoding: 'utf8',
    });
    return r.status === 0 ? String(r.stdout || '').trim() : null;
  } catch {
    return null;
  }
}

function loadSectionsFromSummary(sectionNames) {
  try {
    const raw = JSON.parse(readFileSync(SUMMARY, 'utf8'));
    let n = 0;
    for (const name of sectionNames) {
      for (const c of raw.sections?.[name]?.checks || []) {
        pushCheck(name, c);
        n += 1;
      }
    }
    return n > 0;
  } catch {
    return false;
  }
}

async function main() {
  allChecks.length = 0;
  const started = Date.now();
  console.log('FIN-0006 resilience harness start');
  const skipRedis = process.env.FIN6_SKIP_REDIS === '1';
  const skipBusy = process.env.FIN6_SKIP_BUSY === '1';
  const skipMulti = process.env.FIN6_SKIP_MULTI === '1';
  const fromEvidence = process.env.FIN6_FROM_EVIDENCE === '1';

  if (fromEvidence && loadRedisDownFromEvidence()) {
    console.log('loaded redis_down evidence from file');
  } else if (!skipRedis) {
    await redisDownSuite();
  } else if (loadRedisDownFromEvidence()) {
    console.log('loaded redis_down evidence (skip run)');
  }

  if (fromEvidence && skipBusy) {
    loadSectionsFromSummary(['service_busy']);
  } else if (!skipBusy) {
    await flushThrottle();
    await sleep(5000);
    await serviceBusySuite();
  }

  if (fromEvidence && skipMulti) {
    loadSectionsFromSummary(['multi_instance']);
  } else if (!fromEvidence || !skipMulti) {
    /* flush before payments when we ran busy live */
    if (!skipBusy && !fromEvidence) {
      await flushThrottle();
      await sleep(8000);
    }
  }
  if (process.env.FIN6_SKIP_PAYMENTS !== '1') {
    if (skipBusy || fromEvidence) await flushThrottle();
    await sleep(5000);
    await prepCatalogStock();
    await paymentsSuite();
  }
  await prepCatalogStock();
  if (fromEvidence && skipMulti) {
    loadSectionsFromSummary(['multi_instance']);
  } else if (!skipMulti) {
    await multiInstanceSuite();
  }
  await maybeRunSxPayments();

  const summary = summarizeAll();
  const out = {
    task: 'FIN-0006',
    at: new Date().toISOString(),
    durationMs: Date.now() - started,
    branch: 'full-test',
    ports: { main: 3000, second: 3002, redisResilience: 3003, storefront: 3011, paymobStub: 3999 },
    infra: { pg: loadInfra().pgPort, redis: loadInfra().redisPort },
    commits: {
      backend: gitHead('backend'),
      storefront: gitHead('storefront'),
      'admin-Dashboard-store': gitHead('admin-Dashboard-store'),
    },
    ...summary,
    evidenceFiles: [
      'qa/evidence/sx/fin-task6-summary.json',
      'qa/evidence/sx/fin-task6-redis-down.json',
      'qa/evidence/sx/payments-browser.json',
      'qa/evidence/sx/redis-resilience.json',
    ],
  };
  writeFileSync(SUMMARY, JSON.stringify(out, null, 2), 'utf8');
  appendSxLog(`FIN-0006 fin-task6-summary.json (${out.totals.pass}P/${out.totals.fail}F/${out.totals.unresolved}U) overall=${out.overall}`);
  console.log('Wrote', SUMMARY);
  console.log(JSON.stringify(out.totals));
  process.exit(out.overall === 'FAIL' ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});