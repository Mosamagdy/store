/**
 * OpenAPI-driven IDOR sweep → qa/evidence/sx/security-matrix.json
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  API_ROOT,
  EVIDENCE_DIR,
  SEED,
  appendSxLog,
  authHeaders,
  login,
  makeRecorder,
  req,
  reqUrl,
  tokensFrom,
  unwrap,
} from './sx-lib.mjs';

const PUBLIC_AUTH = new Set([
  '/auth/register',
  '/auth/login',
  '/auth/refresh',
  '/auth/logout',
  '/auth/claim-account',
]);

const METHODS = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options'];

function stripApiPrefix(p) {
  if (p.startsWith('/api/v1')) return p.slice('/api/v1'.length) || '/';
  return p;
}

function isProtectedPath(apiPath, op) {
  if (op?.security?.length === 0) return false;
  if (op?.security?.some((s) => Object.keys(s).length)) return true;
  if (PUBLIC_AUTH.has(apiPath)) return false;
  if (apiPath.startsWith('/health')) return false;
  if (apiPath.startsWith('/products') && (op?.get || op?.head)) return false;
  if (apiPath.startsWith('/categories')) return false;
  if (apiPath.startsWith('/cart')) return false;
  if (apiPath.startsWith('/checkout/preview')) return false;
  if (apiPath.startsWith('/payments/paymob/webhook')) return false;
  if (apiPath.startsWith('/admin/')) return true;
  if (apiPath.startsWith('/me') || apiPath.startsWith('/orders') || apiPath.startsWith('/auth/sessions')) return true;
  if (apiPath.startsWith('/wishlist')) return true;
  return Boolean(op?.security);
}

function substitutePath(path, ids) {
  let out = path;
  // Prefer resource-specific ids so /admin/products/{id} doesn't get a customer UUID.
  let idVal = ids.genericB || ids.genericA;
  if (path.includes('/products')) idVal = ids.product || idVal;
  else if (path.includes('/orders')) idVal = ids.orderB || ids.orderA || idVal;
  else if (path.includes('/customers')) idVal = ids.customerB || ids.customerA || idVal;
  else if (path.includes('/categories')) idVal = ids.category || idVal;
  else if (path.includes('/coupons') || path.includes('/discounts')) idVal = ids.coupon || idVal;
  else if (path.includes('/addresses')) idVal = ids.address || idVal;
  const replacements = [
    [/\{orderId\}/gi, ids.orderB || ids.orderA || ids.anyOrder],
    [/\{id\}/gi, idVal],
    [/\{productId\}/gi, ids.product],
    [/\{imageId\}/gi, ids.imageId || '00000000-0000-4000-8000-000000000001'],
    [/\{userId\}/gi, ids.customerB],
    [/\{customerId\}/gi, ids.customerB],
  ];
  for (const [re, val] of replacements) {
    if (val) out = out.replace(re, val);
  }
  return out;
}

function actorToken(actors, name) {
  return actors[name]?.access || '';
}

function expectedStatus(actor, apiPath, method, ctx) {
  const m = method.toUpperCase();
  const adminPath = apiPath.startsWith('/admin');
  const ownerPath = apiPath.startsWith('/orders/') && apiPath.includes(ctx.ids.orderA);
  const foreignOrder =
    apiPath.startsWith('/orders/') && ctx.ids.orderB && apiPath.includes(ctx.ids.orderB);

  if (actor === 'guest') {
    // Public-ish payment status may 400/404 without auth depending on order proof
    if (apiPath.startsWith('/payments/')) return '401|403|400|404';
    if (apiPath.startsWith('/me/password')) return '401|403|429';
    return adminPath || apiPath.startsWith('/me') ? '401|403|429' : '401|429';
  }
  if (actor === 'customerA') {
    if (adminPath) return '403';
    if (foreignOrder) return '403|404';
    if (ownerPath) return '200|404';
    return '2xx|4xx';
  }
  if (actor === 'customerB') {
    if (adminPath) return '403';
    if (ownerPath) return '403|404';
    if (foreignOrder) return '200|404';
    return '2xx|4xx';
  }
  if (actor === 'staff') {
    if (adminPath && m === 'POST' && apiPath === '/admin/products') return '403';
    if (adminPath && m === 'DELETE' && apiPath.includes('/admin/products/')) return '403';
    if (adminPath && apiPath.includes('/status') && m === 'PATCH') return '200|201|403|400';
    if (adminPath && apiPath.includes('/bulk')) return '200|201|403|400';
    if (adminPath && apiPath.includes('/search')) return '200|400|403|404';
    if (adminPath) return '200|201|403|404|400';
    return '2xx|4xx';
  }
  if (actor === 'admin') return '2xx|4xx';
  return 'any';
}

function matchesExpected(status, expected) {
  if (expected === 'any') return true;
  return expected.split('|').some((p) => {
    if (p === '2xx') return status >= 200 && status < 300;
    if (p === '4xx') return status >= 400 && status < 500;
    return String(status) === p;
  });
}

function idorFail(actor, apiPath, status, body, ctx) {
  if (status === 500) return true;
  if (actor === 'customerB' && apiPath.startsWith('/orders/') && apiPath.includes(ctx.ids.orderA)) {
    if (status === 200 && body && typeof body === 'object') {
      const id = body?.id || body?.order?.id;
      if (id === ctx.ids.orderA) return true;
    }
  }
  return false;
}

async function loadOpenApi() {
  const primary = await reqUrl(`${API_ROOT}/api/docs-json`);
  if (primary.status === 200 && primary.body?.paths) return primary.body;
  const alt = await reqUrl(`${API_ROOT}/api/docs/json`);
  if (alt.status === 200 && alt.body?.paths) return alt.body;
  throw new Error(`OpenAPI fetch failed (${primary.status} / ${alt.status})`);
}

async function main() {
  const { record } = makeRecorder('sx-idor-sweep');
  const matrix = [];

  let openapi;
  try {
    openapi = await loadOpenApi();
    record('openapi.load', 'PASS', `paths=${Object.keys(openapi.paths).length}`);
  } catch (e) {
    record('openapi.load', 'FAIL', String(e.message || e));
    writeFileSync(
      join(EVIDENCE_DIR, 'security-matrix.json'),
      JSON.stringify({ summary: { pass: 0, fail: 1, total: 1 }, results: [] }, null, 2),
    );
    process.exit(1);
  }

  const actors = {};
  for (const [key, cred] of Object.entries({
    customerA: SEED.customer,
    customerB: SEED.customer2,
    staff: SEED.staff,
    admin: SEED.admin,
  })) {
    let r = await login(cred.email, cred.password, { noRetry: true });
    if (r.status === 429) {
      await new Promise((res) => setTimeout(res, 65_000));
      r = await login(cred.email, cred.password, { noRetry: true });
    }
    actors[key] = { ...tokensFrom(r.body), loginStatus: r.status };
    console.log(`actor ${key} login=${r.status} token=${Boolean(actors[key].access)}`);
  }

  const ids = {
    customerA: unwrap((await req('/me', { headers: authHeaders(actors.customerA.access) })).body)?.id,
    customerB: unwrap((await req('/me', { headers: authHeaders(actors.customerB.access) })).body)?.id,
  };
  const asList = (body) => {
    const u = unwrap(body);
    if (Array.isArray(u?.items)) return u.items;
    if (Array.isArray(u)) return u;
    return [];
  };
  const oa = await req('/orders?limit=5', { headers: authHeaders(actors.customerA.access) });
  const ob = await req('/orders?limit=5', { headers: authHeaders(actors.customerB.access) });
  const listA = asList(oa.body);
  const listB = asList(ob.body);
  ids.orderA = listA[0]?.id;
  ids.orderB = listB[0]?.id;
  ids.anyOrder = ids.orderA || ids.orderB;
  ids.genericA = ids.orderA || ids.customerA;
  ids.genericB = ids.orderB || ids.customerB;

  const prod = await req('/admin/products?limit=3', { headers: authHeaders(actors.admin.access) });
  const pl = asList(prod.body);
  ids.product = pl[0]?.id;
  const cats = await req('/admin/categories?limit=3', { headers: authHeaders(actors.admin.access) });
  ids.category = asList(cats.body)[0]?.id;
  console.log('ids', { product: ids.product, orderA: ids.orderA, orderB: ids.orderB, category: ids.category });

  const ctx = { ids, actors };
  let pass = 0;
  let fail = 0;
  let unresolved = 0;

  // Prefer reads for breadth; keep a small set of mutating probes (price/delete/refund).
  const MUTATING_ALLOW = [
    /^\/admin\/products\/[^/]+$/,
    /^\/admin\/products$/,
    /^\/admin\/orders\/[^/]+\/status$/,
    /^\/me\/password$/,
  ];

  const jobs = [];
  for (const [rawPath, item] of Object.entries(openapi.paths)) {
    const apiPath = stripApiPrefix(rawPath);
    for (const method of METHODS) {
      const op = item[method];
      if (!op) continue;
      if (method === 'options' || method === 'head') continue;
      if (!isProtectedPath(apiPath, op)) continue;
      // SSE / long-poll hang forever under fetch without abort
      if (/\/stream(\/|$)/.test(apiPath) || /event-stream/i.test(JSON.stringify(op))) continue;
      const m = method.toUpperCase();
      if (m !== 'GET' && !MUTATING_ALLOW.some((re) => re.test(apiPath))) continue;

      const route = substitutePath(apiPath, ids);
      const body =
        m === 'GET' || m === 'DELETE'
          ? undefined
          : JSON.stringify(op.requestBody ? { note: 'sx-idor-probe' } : {});

      for (const actor of ['guest', 'customerA', 'customerB', 'staff', 'admin']) {
        jobs.push({ route, method: m, actor, body, apiPath });
      }
    }
  }

  const CONCURRENCY = 8;
  let cursor = 0;
  async function worker() {
    while (cursor < jobs.length) {
      const i = cursor++;
      const job = jobs[i];
      const token = job.actor === 'guest' ? '' : actorToken(actors, job.actor);
      if (job.actor !== 'guest' && !token) {
        matrix.push({
          route: job.route,
          method: job.method,
          actor: job.actor,
          expected: 'login',
          actual: 'no_token',
          pass: false,
        });
        unresolved += 1;
        continue;
      }
      const expected = expectedStatus(job.actor, job.route, job.method, ctx);
      let r;
      try {
        r = await req(job.route, {
          method: job.method,
          headers: authHeaders(token),
          body: job.body,
          noRetry: true,
        });
      } catch (e) {
        matrix.push({
          route: job.route,
          method: job.method,
          actor: job.actor,
          expected,
          actual: `error:${e.message || e}`,
          pass: false,
        });
        fail += 1;
        continue;
      }
      const data = unwrap(r.body);
      let ok = matchesExpected(r.status, expected) && !idorFail(job.actor, job.route, r.status, data, ctx);
      if (job.actor === 'guest' && r.status === 401) ok = true;
      if (job.actor === 'customerB' && ids.orderA && job.route.includes(ids.orderA) && r.status === 200) {
        ok = false;
      }
      matrix.push({
        route: job.route,
        method: job.method,
        actor: job.actor,
        expected,
        actual: r.status,
        pass: ok,
      });
      if (ok) pass += 1;
      else fail += 1;
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
  console.log(`idor jobs=${jobs.length} done`);

  record('idor.matrix', fail === 0 ? 'PASS' : 'FAIL', `rows=${matrix.length} pass=${pass} fail=${fail}`);
  const payload = {
    at: new Date().toISOString(),
    summary: { pass, fail, unresolved, total: matrix.length },
    results: matrix,
    checks: [{ id: 'idor.matrix', pass: fail === 0, status: fail === 0 ? 'PASS' : 'FAIL' }],
  };
  writeFileSync(join(EVIDENCE_DIR, 'security-matrix.json'), JSON.stringify(payload, null, 2), 'utf8');
  appendSxLog(`sx-idor-sweep → security-matrix.json (${pass}P/${fail}F/${unresolved}U)`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});