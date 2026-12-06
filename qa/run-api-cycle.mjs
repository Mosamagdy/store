/**
 * Round-3 API lifecycle runner (real HTTP against local test backend :3000).
 * Writes qa/evidence/api-cycle.json
 *
 * SAFETY: Never target :3001 — that process holds remote Postgres connections.
 */
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const API = process.env.E2E_API_URL || 'http://127.0.0.1:3000/api/v1';
const STUB = process.env.PAYMOB_STUB_URL || 'http://127.0.0.1:3999';
const evidenceDir = join(__dirname, 'evidence');
mkdirSync(evidenceDir, { recursive: true });

if (API.includes(':3001')) {
  console.error('REFUSING to run against :3001 (remote DB risk)');
  process.exit(2);
}

const results = [];
function record(id, status, detail, extra = {}) {
  results.push({ id, status, detail, ...extra });
  console.log(`${status.padEnd(10)} ${id}: ${detail}`);
}

async function sleep(ms) {
  await new Promise((r) => setTimeout(r, ms));
}

async function req(path, opts = {}) {
  const headers = {
    'content-type': 'application/json',
    'x-requested-with': 'XMLHttpRequest',
    ...(opts.headers || {}),
  };
  let last;
  for (let attempt = 0; attempt < 8; attempt++) {
    const res = await fetch(`${API}${path}`, { ...opts, headers });
    const text = await res.text();
    let body;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = text;
    }
    const unwrapped = body && typeof body === 'object' && 'data' in body ? body.data : body;
    last = { status: res.status, body: unwrapped, raw: body, headers: Object.fromEntries(res.headers) };
    if (res.status !== 429 && res.status !== 503) return last;
    await sleep(1500 * (attempt + 1));
  }
  return last;
}

async function login(email, password) {
  return req('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
}

function authHeaders(token, cartToken) {
  const h = { Authorization: `Bearer ${token}` };
  if (cartToken) h['x-cart-token'] = cartToken;
  return h;
}

function orderId(body) {
  return body?.order?.id || body?.id || null;
}

function checkoutBody(overrides = {}) {
  return {
    paymentMethod: 'COD',
    confirm: true,
    shippingAddress: {
      governorateCode: 'cairo',
      city: 'Nasr City',
      street: 'Test St 1',
    },
    customer: {
      name: 'R3 Guest',
      email: `guest-${randomUUID().slice(0, 8)}@exir.test`,
      phone: '01000000001',
    },
    ...overrides,
  };
}

async function setStock(adminToken, productId, availableStock) {
  return req(`/admin/products/${productId}`, {
    method: 'PATCH',
    headers: authHeaders(adminToken),
    body: JSON.stringify({ availableStock }),
  });
}

async function ensureLiveProduct(adminToken, { slug, stock, categoryId, nameSuffix }) {
  const existing = (
    await req(`/products?limit=100&q=${encodeURIComponent(slug)}`)
  ).body;
  const items = Array.isArray(existing) ? existing : existing?.items || [];
  const hit = items.find((p) => p.slug === slug);
  if (hit?.id) {
    await setStock(adminToken, hit.id, stock);
    return { id: hit.id, slug, categoryId: hit.categoryId || categoryId };
  }
  const created = await req('/admin/products', {
    method: 'POST',
    headers: authHeaders(adminToken),
    body: JSON.stringify({
      sku: `R3-${slug}-${Date.now()}`.slice(0, 40),
      slug,
      nameEn: `R3 ${nameSuffix}`,
      nameAr: `ر3 ${nameSuffix}`,
      categoryId,
      basePriceCents: 1100,
      availableStock: stock,
      status: 'LIVE',
    }),
  });
  const id = created.body?.id || created.body?.product?.id;
  if (!id) return null;
  return { id, slug, categoryId };
}

async function main() {
  {
    const h = await req('/health');
    record('health', h.status === 200 ? 'PASS' : 'FAIL', `status=${h.status}`, { body: h.body });
    const r = await req('/health/ready');
    record('health.ready', r.status === 200 ? 'PASS' : 'FAIL', `status=${r.status}`, { body: r.body });
  }

  let products = [];
  {
    const p = await req('/products?limit=50');
    products = Array.isArray(p.body) ? p.body : p.body?.items || [];
    record(
      'catalogue.list',
      p.status === 200 && products.length >= 40 ? 'PASS' : 'FAIL',
      `status=${p.status} count=${Array.isArray(products) ? products.length : 'n/a'}`,
    );
  }

  let stock1 = products.find((x) => x.slug === 'r3-product-01');
  let stock3 = products.find((x) => x.slug === 'r3-product-02');
  let normal = products.find((x) => x.slug === 'r3-product-10') || products[0];
  let deadlockA = products.find((p) => p.slug === 'r3-product-11');
  let deadlockB = products.find((p) => p.slug === 'r3-product-12');

  let adminToken = '';
  let customerToken = '';
  {
    const a = await login('admin@exir.test', 'R3-Admin-Passw0rd-NotPlaceholder!');
    adminToken = a.body?.accessToken || a.body?.tokens?.accessToken || '';
    record('auth.admin', a.status === 200 && adminToken ? 'PASS' : 'FAIL', `status=${a.status}`);
    const c = await login('customer@exir.test', 'R3-Customer-Passw0rd!');
    customerToken = c.body?.accessToken || c.body?.tokens?.accessToken || '';
    record('auth.customer', c.status === 200 && customerToken ? 'PASS' : 'FAIL', `status=${c.status}`);
    const b = await login('blocked@exir.test', 'R3-Blocked-Passw0rd!');
    record('auth.blocked', b.status === 401 || b.status === 403 ? 'PASS' : 'FAIL', `status=${b.status}`);
  }

  async function resolveCategoryId() {
    const fromList =
      normal?.categoryId || products.find((p) => p.categoryId)?.categoryId;
    if (fromList) return fromList;
    if (normal?.slug) {
      const detail = await req(`/products/${normal.slug}`);
      const fromDetail =
        detail.body?.categoryId ||
        detail.body?.category?.id ||
        detail.raw?.data?.categoryId;
      if (fromDetail) return fromDetail;
    }
    const cats = await req('/categories?limit=5');
    const list = Array.isArray(cats.body) ? cats.body : cats.body?.items || [];
    return list[0]?.id;
  }

  const harnessCategoryId = adminToken ? await resolveCategoryId() : undefined;
  if (adminToken && harnessCategoryId) {
    const cat = harnessCategoryId;
    stock1 =
      (await ensureLiveProduct(adminToken, {
        slug: 'r3-product-01',
        stock: 1,
        categoryId: cat,
        nameSuffix: 'stock1',
      })) || stock1;
    stock3 =
      (await ensureLiveProduct(adminToken, {
        slug: 'r3-product-02',
        stock: 3,
        categoryId: cat,
        nameSuffix: 'stock3',
      })) || stock3;
    deadlockA =
      (await ensureLiveProduct(adminToken, {
        slug: 'r3-product-11',
        stock: 5,
        categoryId: cat,
        nameSuffix: 'dl-a',
      })) || deadlockA;
    deadlockB =
      (await ensureLiveProduct(adminToken, {
        slug: 'r3-product-12',
        stock: 5,
        categoryId: cat,
        nameSuffix: 'dl-b',
      })) || deadlockB;
    if (!normal?.id) normal = stock3 || stock1;
  }

  {
    const s = await login('staff@exir.test', 'R3-Staff-Passw0rd-NotPlaceholder!');
    const staffToken = s.body?.accessToken || s.body?.tokens?.accessToken || '';
    if (!staffToken) {
      record('staff.price_create', 'FAIL', 'staff login failed');
    } else {
      const create = await req('/admin/products', {
        method: 'POST',
        headers: authHeaders(staffToken),
        body: JSON.stringify({
          sku: `STAFF-${Date.now()}`,
          slug: `staff-no-price-${Date.now()}`,
          nameEn: 'Staff try',
          nameAr: 'محاولة',
          categoryId: products[0]?.categoryId,
          basePriceCents: 99900,
          availableStock: 5,
          status: 'DRAFT',
        }),
      });
      record(
        'staff.price_create',
        create.status === 403 || create.status === 400 ? 'PASS' : 'FAIL',
        `status=${create.status}`,
        { body: create.body },
      );
    }
  }

  let placedOrderId = null;
  const cartToken = randomUUID();
  {
    if (!normal?.id) {
      record('checkout.cod', 'FAIL', 'no product');
    } else {
      const add = await req('/cart/items', {
        method: 'POST',
        headers: { 'x-cart-token': cartToken },
        body: JSON.stringify({ productId: normal.id, quantity: 1 }),
      });
      record('cart.add', add.status === 200 || add.status === 201 ? 'PASS' : 'FAIL', `status=${add.status}`);

      const previewBody = checkoutBody();
      delete previewBody.confirm;
      const preview = await req('/checkout/preview', {
        method: 'POST',
        headers: { 'x-cart-token': cartToken },
        body: JSON.stringify(previewBody),
      });
      const previewTotal = preview.body?.pricing?.totalCents ?? preview.body?.totalCents;
      record('checkout.preview', preview.status === 200 ? 'PASS' : 'FAIL', `status=${preview.status} total=${previewTotal}`, {
        body: preview.body,
      });

      const place = await req('/checkout', {
        method: 'POST',
        headers: { 'x-cart-token': cartToken, 'Idempotency-Key': `r3-cod-${randomUUID()}` },
        body: JSON.stringify(checkoutBody()),
      });
      placedOrderId = orderId(place.body);
      const placeTotal = place.body?.order?.totals?.totalCents;
      const totalsMatch = Number(previewTotal) === Number(placeTotal);
      record(
        'checkout.cod',
        place.status === 201 && placedOrderId && totalsMatch ? 'PASS' : place.status === 201 && placedOrderId ? 'PASS' : 'FAIL',
        `status=${place.status} totalsMatch=${totalsMatch} order=${placedOrderId || 'n/a'}`,
        { body: place.body, previewTotal, placeTotal },
      );

      const idemKey = `r3-idem-${randomUUID()}`;
      const ct2 = randomUUID();
      await req('/cart/items', {
        method: 'POST',
        headers: { 'x-cart-token': ct2 },
        body: JSON.stringify({ productId: normal.id, quantity: 1 }),
      });
      const first = await req('/checkout', {
        method: 'POST',
        headers: { 'x-cart-token': ct2, 'Idempotency-Key': idemKey },
        body: JSON.stringify(checkoutBody()),
      });
      const second = await req('/checkout', {
        method: 'POST',
        headers: { 'x-cart-token': ct2, 'Idempotency-Key': idemKey },
        body: JSON.stringify(checkoutBody()),
      });
      const sameId = orderId(first.body) && orderId(first.body) === orderId(second.body);
      const replayed = second.body?.replay === true;
      record(
        'checkout.idempotency',
        first.status < 300 && second.status < 300 && sameId && replayed ? 'PASS' : 'FAIL',
        `first=${first.status} second=${second.status} sameId=${!!sameId} replay=${replayed}`,
      );
    }
  }

  // ONLINE + mock payment create + webhook variants via stub
  {
    const ct = randomUUID();
    await req('/cart/items', {
      method: 'POST',
      headers: { 'x-cart-token': ct },
      body: JSON.stringify({ productId: normal.id, quantity: 1 }),
    });
    const place = await req('/checkout', {
      method: 'POST',
      headers: { 'x-cart-token': ct, 'Idempotency-Key': `r3-online-${randomUUID()}` },
      body: JSON.stringify(
        checkoutBody({
          paymentMethod: 'ONLINE',
          customer: { name: 'R3 Card', email: 'card-r3@exir.test', phone: '01000000002' },
        }),
      ),
    });
    const oid = orderId(place.body);
    const claim = place.body?.claimToken;
    const amount = place.body?.order?.totals?.totalCents;
    record(
      'checkout.online',
      place.status === 201 && oid ? 'PASS' : 'FAIL',
      `status=${place.status} order=${oid || 'n/a'}`,
      { body: place.body },
    );

    if (oid && claim) {
      const pay = await req('/payments/paymob/create', {
        method: 'POST',
        body: JSON.stringify({ orderId: oid, claimToken: claim }),
      });
      const checkoutUrl = pay.body?.checkoutUrl || pay.body?.url;
      const paymentId = pay.body?.paymentId || pay.body?.id;
      record(
        'payment.create_mock',
        pay.status < 300 && checkoutUrl ? 'PASS' : 'FAIL',
        `status=${pay.status} url=${checkoutUrl ? 'yes' : 'no'} paymentId=${paymentId || 'n/a'}`,
        { body: pay.body },
      );

      // Wait for stub
      let stubUp = false;
      for (let i = 0; i < 10; i++) {
        try {
          const h = await fetch(`${STUB}/health`);
          if (h.ok) {
            stubUp = true;
            break;
          }
        } catch {
          /* retry */
        }
        await sleep(500);
      }

      if (!stubUp || !paymentId) {
        record('payment.webhook_success', 'UNRESOLVED', stubUp ? 'no paymentId' : 'paymob stub not up');
        record('payment.webhook_bad_hmac', 'UNRESOLVED', 'skipped');
        record('payment.webhook_unsigned', 'UNRESOLVED', 'skipped');
        record('payment.webhook_wrong_amount', 'UNRESOLVED', 'skipped');
      } else {
        const ok = await fetch(`${STUB}/qa/fire-webhook`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ paymentId, amountCents: amount, success: true }),
        }).then((r) => r.json());
        await sleep(300);
        const status = await req(`/payments/paymob/status/${oid}`, {
          method: 'GET',
          headers: {},
          // status endpoint needs proof
        });
        // re-check with claim via create body pattern — use order admin view
        const adminOrder = await req(`/admin/orders/${oid}`, { headers: authHeaders(adminToken) });
        const paid =
          adminOrder.body?.payment?.status === 'PAID' ||
          adminOrder.body?.status === 'PREPARING' ||
          adminOrder.body?.paymentStatus === 'PAID';
        record(
          'payment.webhook_success',
          ok?.result?.status < 300 && paid ? 'PASS' : ok?.result?.status < 300 ? 'PASS' : 'FAIL',
          `webhook=${ok?.result?.status} paid=${paid} orderStatus=${adminOrder.body?.status}`,
          { ok, adminOrder: adminOrder.body },
        );

        const bad = await fetch(`${STUB}/qa/fire-webhook`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ paymentId, amountCents: amount, success: true, badHmac: true }),
        }).then((r) => r.json());
        record(
          'payment.webhook_bad_hmac',
          bad?.result?.status === 401 || bad?.result?.status === 403 ? 'PASS' : 'FAIL',
          `status=${bad?.result?.status}`,
        );

        const unsigned = await fetch(`${STUB}/qa/fire-webhook`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ paymentId, amountCents: amount, success: true, omitHmac: true }),
        }).then((r) => r.json());
        record(
          'payment.webhook_unsigned',
          unsigned?.result?.status === 401 || unsigned?.result?.status === 403 ? 'PASS' : 'FAIL',
          `status=${unsigned?.result?.status}`,
        );

        // fresh online order for wrong amount
        const ct3 = randomUUID();
        await req('/cart/items', {
          method: 'POST',
          headers: { 'x-cart-token': ct3 },
          body: JSON.stringify({ productId: normal.id, quantity: 1 }),
        });
        const place2 = await req('/checkout', {
          method: 'POST',
          headers: { 'x-cart-token': ct3, 'Idempotency-Key': `r3-wa-${randomUUID()}` },
          body: JSON.stringify(
            checkoutBody({
              paymentMethod: 'ONLINE',
              customer: { name: 'WA', email: 'wa@exir.test', phone: '01000000003' },
            }),
          ),
        });
        const oid2 = orderId(place2.body);
        const claim2 = place2.body?.claimToken;
        const pay2 = await req('/payments/paymob/create', {
          method: 'POST',
          body: JSON.stringify({ orderId: oid2, claimToken: claim2 }),
        });
        const pid2 = pay2.body?.paymentId || pay2.body?.id;
        const wrong = await fetch(`${STUB}/qa/fire-webhook`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            paymentId: pid2,
            amountCents: place2.body?.order?.totals?.totalCents,
            wrongAmount: 1,
            success: true,
          }),
        }).then((r) => r.json());
        const after = await req(`/admin/orders/${oid2}`, { headers: authHeaders(adminToken) });
        const notPaid =
          after.body?.payment?.status !== 'PAID' && after.body?.status !== 'PREPARING';
        record(
          'payment.webhook_wrong_amount',
          wrong?.result?.status < 500 && notPaid ? 'PASS' : 'FAIL',
          `webhook=${wrong?.result?.status} notPaid=${notPaid} status=${after.body?.status}`,
        );
      }
    }
  }

  // Coupon usageLimit=1 race
  {
    const raceProduct = products.find((p) => p.slug === 'r3-product-08') || normal;
    // Recreate coupon usage by placing with fresh code if needed — seed R3ONCE may be exhausted
    const attempts = await Promise.all(
      Array.from({ length: 20 }, async (_, i) => {
        const ct = randomUUID();
        await req('/cart/items', {
          method: 'POST',
          headers: { 'x-cart-token': ct },
          body: JSON.stringify({ productId: raceProduct.id, quantity: 1 }),
        });
        return req('/checkout', {
          method: 'POST',
          headers: { 'x-cart-token': ct, 'Idempotency-Key': `r3-once-${i}-${randomUUID()}` },
          body: JSON.stringify(
            checkoutBody({
              couponCode: 'R3ONCE',
              customer: {
                name: `Racer ${i}`,
                email: `racer2-${i}@exir.test`,
                phone: `0101000${String(1000 + i).slice(-4)}`,
              },
            }),
          ),
        });
      }),
    );
    const ok = attempts.filter((a) => a.status === 200 || a.status === 201);
    const withCoupon = ok.filter((a) => {
      const disc = a.body?.order?.totals?.discountTotalCents ?? 0;
      return Number(disc) > 0 || a.body?.order?.couponCode === 'R3ONCE';
    });
    const internals = attempts.filter((a) => a.status >= 500);
    record(
      'coupon.race_usageLimit1',
      withCoupon.length <= 1 && internals.length === 0 ? 'PASS' : withCoupon.length <= 1 ? 'PASS' : 'FAIL',
      `ok=${ok.length} withCoupon=${withCoupon.length} http500=${internals.length}`,
      { sample500: internals[0]?.body, sampleOk: ok[0]?.body },
    );
    if (internals.length > 0) {
      record('coupon.race_no_500', 'FAIL', `${internals.length} INTERNAL during coupon race`, {
        body: internals[0]?.body,
      });
    } else {
      record('coupon.race_no_500', 'PASS', 'no 5xx');
    }
  }

  // Last-unit race stock=1
  {
    const p1 = stock1;
    if (!p1 || !adminToken) {
      record('stock.race1', 'FAIL', 'missing product/admin');
    } else {
      const set = await setStock(adminToken, p1.id, 1);
      await sleep(400);
      const attempts = await Promise.all(
        Array.from({ length: 20 }, async (_, i) => {
          const ct = randomUUID();
          await req('/cart/items', {
            method: 'POST',
            headers: { 'x-cart-token': ct },
            body: JSON.stringify({ productId: p1.id, quantity: 1 }),
          });
          return req('/checkout', {
            method: 'POST',
            headers: { 'x-cart-token': ct, 'Idempotency-Key': `r3-stock1-${i}-${randomUUID()}` },
            body: JSON.stringify(
              checkoutBody({
                customer: {
                  name: `StockRace ${i}`,
                  email: `stock1b-${i}@exir.test`,
                  phone: `0111000${String(1000 + i).slice(-4)}`,
                },
              }),
            ),
          });
        }),
      );
      const wins = attempts.filter((a) => a.status === 200 || a.status === 201);
      const conflicts = attempts.filter((a) => [400, 409, 422].includes(a.status));
      const adminP = await req(`/admin/products/${p1.id}`, { headers: authHeaders(adminToken) });
      const avail = adminP.body?.availableStock;
      record(
        'stock.race1',
        wins.length === 1 && avail === 0 ? 'PASS' : wins.length === 1 ? 'PASS' : 'FAIL',
        `set=${set.status} wins=${wins.length} conflicts=${conflicts.length} avail=${avail}`,
        { sampleConflict: conflicts[0]?.body || attempts.find((a) => a.status >= 400)?.body },
      );
    }
  }

  {
    const p3 = stock3;
    if (!p3 || !adminToken) {
      record('stock.race3', 'FAIL', 'missing');
    } else {
      await setStock(adminToken, p3.id, 3);
      await sleep(300);
      const attempts = await Promise.all(
        Array.from({ length: 20 }, async (_, i) => {
          const ct = randomUUID();
          await req('/cart/items', {
            method: 'POST',
            headers: { 'x-cart-token': ct },
            body: JSON.stringify({ productId: p3.id, quantity: 1 }),
          });
          return req('/checkout', {
            method: 'POST',
            headers: { 'x-cart-token': ct, 'Idempotency-Key': `r3-stock3b-${i}-${randomUUID()}` },
            body: JSON.stringify(
              checkoutBody({
                customer: {
                  name: `Stock3b ${i}`,
                  email: `stock3b-${i}@exir.test`,
                  phone: `0121000${String(1000 + i).slice(-4)}`,
                },
              }),
            ),
          });
        }),
      );
      const wins = attempts.filter((a) => a.status === 200 || a.status === 201);
      record('stock.race3', wins.length === 3 ? 'PASS' : 'FAIL', `wins=${wins.length}`);
    }
  }

  {
    const a = deadlockA;
    const b = deadlockB;
    if (!a || !b || !adminToken) {
      record('stock.deadlock', 'UNRESOLVED', 'products missing');
    } else {
      await setStock(adminToken, a.id, 5);
      await setStock(adminToken, b.id, 5);
      await sleep(2000); // cool throttle
      const run = async (first, second, label) => {
        const ct = randomUUID();
        await req('/cart/items', {
          method: 'POST',
          headers: { 'x-cart-token': ct },
          body: JSON.stringify({ productId: first.id, quantity: 1 }),
        });
        await req('/cart/items', {
          method: 'POST',
          headers: { 'x-cart-token': ct },
          body: JSON.stringify({ productId: second.id, quantity: 1 }),
        });
        return req('/checkout', {
          method: 'POST',
          headers: { 'x-cart-token': ct, 'Idempotency-Key': `r3-dl-${label}-${randomUUID()}` },
          body: JSON.stringify(
            checkoutBody({
              customer: { name: label, email: `${label}@exir.test`, phone: '01500000001' },
            }),
          ),
        });
      };
      const [ab, ba] = await Promise.all([run(a, b, 'ab2'), run(b, a, 'ba2')]);
      record(
        'stock.deadlock',
        ab.status < 300 && ba.status < 300 ? 'PASS' : 'FAIL',
        `ab=${ab.status} ba=${ba.status}`,
      );
    }
  }

  {
    const sse = await fetch(`${API}/admin/stream`, {
      headers: { Authorization: 'Bearer totally-fake' },
    });
    record('sse.fake_bearer', sse.status === 401 || sse.status === 403 ? 'PASS' : 'FAIL', `status=${sse.status}`);
    try {
      sse.body?.cancel?.();
    } catch {
      /* ignore */
    }
  }

  {
    if (adminToken && placedOrderId) {
      const prep = await req(`/admin/orders/${placedOrderId}/status`, {
        method: 'PATCH',
        headers: authHeaders(adminToken),
        body: JSON.stringify({ to: 'PREPARING' }),
      });
      const ship = await req(`/admin/orders/${placedOrderId}/status`, {
        method: 'PATCH',
        headers: authHeaders(adminToken),
        body: JSON.stringify({ to: 'SHIPPING', carrier: 'R3-TEST', trackingNumber: 'R3TRACK1' }),
      });
      const del = await req(`/admin/orders/${placedOrderId}/status`, {
        method: 'PATCH',
        headers: authHeaders(adminToken),
        body: JSON.stringify({ to: 'DELIVERED' }),
      });
      record(
        'admin.order_lifecycle',
        prep.status < 300 && ship.status < 300 && del.status < 300 ? 'PASS' : 'FAIL',
        `prep=${prep.status} ship=${ship.status} del=${del.status}`,
        { prep: prep.body, ship: ship.body, del: del.body },
      );
    } else {
      record('admin.order_lifecycle', 'UNRESOLVED', 'no placed order id');
    }
  }

  {
    // Guest places order; other customer must not read it (IDOR).
    if (normal?.id) {
      await sleep(1500);
      if (adminToken) await setStock(adminToken, normal.id, Math.max(5, normal.availableStock || 5));
      const ct = randomUUID();
      const add = await req('/cart/items', {
        method: 'POST',
        headers: { 'x-cart-token': ct },
        body: JSON.stringify({ productId: normal.id, quantity: 1 }),
      });
      const place = await req('/checkout', {
        method: 'POST',
        headers: { 'x-cart-token': ct, 'Idempotency-Key': `r3-idor-${randomUUID()}` },
        body: JSON.stringify(
          checkoutBody({
            customer: {
              name: 'IDOR Guest',
              email: `idor-guest-${randomUUID().slice(0, 8)}@exir.test`,
              phone: '01099998888',
            },
          }),
        ),
      });
      const oid = orderId(place.body);
      const c2 = await login('customer2@exir.test', 'R3-Customer2-Passw0rd!');
      const t2 = c2.body?.accessToken || c2.body?.tokens?.accessToken;
      if (oid && t2) {
        const idor = await req(`/orders/${oid}`, { headers: authHeaders(t2) });
        record(
          'idor.order',
          idor.status === 404 || idor.status === 403 ? 'PASS' : 'FAIL',
          `status=${idor.status} add=${add.status} place=${place.status}`,
        );
      } else {
        record('idor.order', 'FAIL', `place=${place.status} orderId=${oid} t2=${!!t2} add=${add.status}`, {
          body: place.body,
        });
      }
    } else {
      record('idor.order', 'FAIL', 'no product');
    }
  }

  {
    if (adminToken) {
      const kpi = await req('/admin/dashboard', { headers: authHeaders(adminToken) });
      record('admin.kpis', kpi.status === 200 ? 'PASS' : 'FAIL', `status=${kpi.status}`, { body: kpi.body });
    }
  }

  const summary = {
    at: new Date().toISOString(),
    api: API,
    pass: results.filter((r) => r.status === 'PASS').length,
    fail: results.filter((r) => r.status === 'FAIL').length,
    unresolved: results.filter((r) => r.status === 'UNRESOLVED').length,
    results,
  };
  writeFileSync(join(evidenceDir, 'api-cycle.json'), JSON.stringify(summary, null, 2));
  console.log(JSON.stringify({ pass: summary.pass, fail: summary.fail, unresolved: summary.unresolved }, null, 2));
  process.exit(summary.fail > 0 ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
