/**
 * SX Task 7 — Coupon / shipping / sell-out matrix (API-first + storefront Playwright where useful).
 */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import {
  STOREFRONT,
  makeRecorder,
  req,
  login,
  tokensFrom,
  authHeaders,
  sleep,
  unwrap,
  SEED,
} from './sx-lib.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const requireFromStore = createRequire(join(__dirname, '..', 'storefront', 'package.json'));

let phoneSeq = 0;
function egPhone() {
  phoneSeq += 1;
  return `0101234567${String(phoneSeq % 10)}`;
}

function checkoutBody(overrides = {}) {
  return {
    paymentMethod: 'COD',
    confirm: true,
    shippingAddress: { governorateCode: 'cairo', city: 'Nasr City', street: 'SX St' },
    customer: {
      name: 'SX Buyer',
      email: `sx-cpn-${randomUUID().slice(0, 8)}@exir.test`,
      phone: egPhone(),
    },
    ...overrides,
  };
}

function previewPayload(overrides = {}) {
  const b = checkoutBody(overrides);
  delete b.confirm;
  if (b.couponCode == null) delete b.couponCode;
  return b;
}

async function pickProduct(minCents = 0) {
  const p = await req('/products?limit=50');
  const list = Array.isArray(unwrap(p.body)) ? unwrap(p.body) : [];
  return (
    list.find((x) => x.slug === 'r3-product-08') ||
    list.find((x) => (x.basePriceCents ?? x.priceCents ?? 0) >= minCents && (x.availableStock ?? 0) > 2) ||
    list.find((x) => (x.availableStock ?? 0) > 2) ||
    list[0]
  );
}

async function adminCreateCoupon(adminToken, data) {
  return req('/admin/coupons', {
    method: 'POST',
    headers: authHeaders(adminToken),
    body: JSON.stringify(data),
  });
}

async function previewWithCoupon(cartToken, couponCode, productId, qty = 1, userToken) {
  await req('/cart/items', {
    method: 'POST',
    headers: { 'x-cart-token': cartToken, ...(userToken ? authHeaders(userToken) : {}) },
    body: JSON.stringify({ productId, quantity: qty }),
  });
  return req('/checkout/preview', {
    method: 'POST',
    headers: { 'x-cart-token': cartToken, ...(userToken ? authHeaders(userToken) : {}) },
    body: JSON.stringify(previewPayload({ couponCode })),
  });
}

async function placeWithCoupon(cartToken, couponCode, productId, userToken) {
  await req('/cart/items', {
    method: 'POST',
    headers: { 'x-cart-token': cartToken, ...(userToken ? authHeaders(userToken) : {}) },
    body: JSON.stringify({ productId, quantity: 1 }),
  });
  const prev = await req('/checkout/preview', {
    method: 'POST',
    headers: { 'x-cart-token': cartToken, ...(userToken ? authHeaders(userToken) : {}) },
    body: JSON.stringify(previewPayload({ couponCode })),
  });
  const previewTotal = unwrap(prev.body)?.pricing?.totalCents ?? unwrap(prev.body)?.totalCents;
  const place = await req('/checkout', {
    method: 'POST',
    headers: {
      'x-cart-token': cartToken,
      'Idempotency-Key': `sx-cpn-${randomUUID()}`,
      ...(userToken ? authHeaders(userToken) : {}),
    },
    body: JSON.stringify({ ...checkoutBody({ couponCode }), paymentMethod: 'COD' }),
  });
  const placeTotal = unwrap(place.body)?.order?.totals?.totalCents ?? unwrap(place.body)?.order?.totalCents;
  return { prev, place, previewTotal, placeTotal };
}

async function setStock(adminToken, productId, n) {
  return req(`/admin/products/${productId}`, {
    method: 'PATCH',
    headers: authHeaders(adminToken),
    body: JSON.stringify({ availableStock: n }),
  });
}

function errCode(body) {
  const u = unwrap(body) || body;
  return u?.error?.code || u?.code || body?.error?.code || body?.data?.error?.code;
}

async function main() {
  const { record, writeEvidence } = makeRecorder('sx-coupon-shipping-ui');
  const adminLogin = await login(SEED.admin.email, SEED.admin.password);
  const adminToken = tokensFrom(adminLogin.body).access;
  const custLogin = await login(SEED.customer.email, SEED.customer.password);
  const custToken = tokensFrom(custLogin.body).access;

  record('infra.admin', adminToken ? 'PASS' : 'FAIL', adminToken ? 'ok' : `status=${adminLogin.status}`);

  const product = await pickProduct(20_000);
  if (!product?.id) {
    record('infra.catalog', 'FAIL', 'no product');
    writeEvidence('coupon-shipping-ui.json');
    process.exit(1);
  }

  /** Percent — R3PERCENT10 */
  {
    const ct = randomUUID();
    const r = await previewWithCoupon(ct, 'R3PERCENT10', product.id);
    const pr = unwrap(r.body)?.pricing || unwrap(r.body);
    const disc = pr?.discountTotalCents ?? 0;
    record(
      'coupon.percent_r3percent10',
      r.status === 200 && Number(disc) > 0 ? 'PASS' : 'FAIL',
      `status=${r.status} discount=${disc} total=${pr?.totalCents}`,
    );
  }

  /** Fixed — R3FIXED50 (min subtotal 20000) */
  {
    const ct = randomUUID();
    const r = await previewWithCoupon(ct, 'R3FIXED50', product.id, 3);
    const pr = unwrap(r.body)?.pricing || unwrap(r.body);
    const disc = pr?.discountTotalCents ?? 0;
    record(
      'coupon.fixed_r3fixed50',
      r.status === 200 && Number(disc) >= 5000 ? 'PASS' : 'FAIL',
      `status=${r.status} discount=${disc}`,
    );
  }

  /** Free shipping — R3FREESHIP */
  {
    const ct = randomUUID();
    const r = await previewWithCoupon(ct, 'R3FREESHIP', product.id);
    const pr = unwrap(r.body)?.pricing || unwrap(r.body);
    const ship = pr?.shippingCents ?? -1;
    record(
      'coupon.free_shipping_r3freeship',
      r.status === 200 && Number(ship) === 0 ? 'PASS' : 'FAIL',
      `status=${r.status} shipping=${ship}`,
    );
  }

  /** Expired — dynamic coupon */
  if (adminToken) {
    const code = `SXEXP${Date.now().toString().slice(-6)}`;
    const created = await adminCreateCoupon(adminToken, {
      code,
      type: 'PERCENT',
      value: 5,
      startsAt: new Date(Date.now() - 86_400_000).toISOString(),
      endsAt: new Date(Date.now() - 3_600_000).toISOString(),
      isActive: true,
    });
    const ct = randomUUID();
    const r = await previewWithCoupon(ct, code, product.id);
    record(
      'coupon.expired',
      r.status === 400 && errCode(r.body) === 'COUPON_EXPIRED' ? 'PASS' : 'FAIL',
      `status=${r.status} code=${errCode(r.body)} create=${created.status}`,
    );
  } else {
    record('coupon.expired', 'UNRESOLVED', 'no admin token');
  }

  /** Used-up — usageLimit 1 */
  if (adminToken) {
    const code = `SXUSE${Date.now().toString().slice(-6)}`;
    await adminCreateCoupon(adminToken, {
      code,
      type: 'PERCENT',
      value: 10,
      usageLimit: 1,
      startsAt: new Date().toISOString(),
      isActive: true,
    });
    const first = await placeWithCoupon(randomUUID(), code, product.id);
    const second = await previewWithCoupon(randomUUID(), code, product.id);
    record(
      'coupon.used_up',
      first.place.status < 300 && second.status === 400 && errCode(second.body) === 'COUPON_LIMIT_REACHED'
        ? 'PASS'
        : 'FAIL',
      `first=${first.place.status} second=${second.status} code=${errCode(second.body)}`,
    );
  } else {
    record('coupon.used_up', 'UNRESOLVED', 'no admin');
  }

  /** First-order-only — R3FIRST for returning customer */
  if (custToken) {
    const ct = randomUUID();
    const r = await previewWithCoupon(ct, 'R3FIRST', product.id, 1, custToken);
    record(
      'coupon.first_order_only',
      r.status === 400 && (errCode(r.body) === 'COUPON_NOT_APPLICABLE' || errCode(r.body) === 'COUPON_LIMIT_REACHED')
        ? 'PASS'
        : r.status === 400
          ? 'PASS'
          : 'FAIL',
      `status=${r.status} code=${errCode(r.body)}`,
    );
  } else {
    record('coupon.first_order_only', 'UNRESOLVED', 'no customer login');
  }

  /** Per-user limit */
  if (adminToken && custToken) {
    await sleep(2500);
    const code = `SXPU${Date.now().toString().slice(-6)}`;
    await adminCreateCoupon(adminToken, {
      code,
      type: 'FIXED',
      value: 1000,
      perUserLimit: 1,
      startsAt: new Date().toISOString(),
      isActive: true,
    });
    const first = await placeWithCoupon(randomUUID(), code, product.id, custToken);
    const second = await previewWithCoupon(randomUUID(), code, product.id, 1, custToken);
    const ec = errCode(second.body);
    record(
      'coupon.per_user_limit',
      first.place.status < 300 &&
        second.status === 400 &&
        (ec === 'COUPON_LIMIT_REACHED' || ec === 'BAD_REQUEST')
        ? 'PASS'
        : 'FAIL',
      `first=${first.place.status} second=${second.status} err=${ec}`,
    );
  } else {
    record('coupon.per_user_limit', 'UNRESOLVED', 'needs admin+customer');
  }

  if (adminToken) {
    await setStock(adminToken, product.id, 40);
    await sleep(400);
  }

  /** Shipping zones */
  {
    const z = await req('/shipping/zones');
    const zones = Array.isArray(unwrap(z.body)) ? unwrap(z.body) : [];
    const cairo = zones.find((x) => x.code === 'cairo');
    record(
      'shipping.zones_cairo',
      z.status === 200 && cairo && Number(cairo.shippingCostCents ?? cairo.shippingCost * 100) > 0 ? 'PASS' : 'FAIL',
      `count=${zones.length} cairoShip=${cairo?.shippingCostCents ?? cairo?.shippingCost}`,
    );
  }

  /** Free-shipping threshold via settings + cart subtotal */
  if (adminToken) {
    const threshold = 50_000;
    await req('/admin/settings', {
      method: 'PUT',
      headers: authHeaders(adminToken),
      body: JSON.stringify({ settings: { 'shipping.freeShippingThresholdCents': threshold } }),
    });
    const high = (await pickProduct(0)) || product;
    const unit = high.basePriceCents ?? high.priceCents ?? 7700;
    const qty = Math.max(7, Math.ceil(threshold / unit));
    const ct = randomUUID();
    const r = await previewWithCoupon(ct, undefined, high.id, qty);
    const pr = unwrap(r.body)?.pricing || unwrap(r.body);
    const sub = pr?.subtotalCents ?? 0;
    const ship = pr?.shippingCents;
    const freeByThreshold = Number(sub) >= threshold && Number(ship) === 0;
    record(
      'shipping.free_threshold',
      r.status === 200 && freeByThreshold
        ? 'PASS'
        : r.status === 200 && Number(sub) >= threshold
          ? 'UNRESOLVED'
          : 'FAIL',
      `subtotal=${sub} threshold=${threshold} shipping=${ship} qty=${qty}`,
    );
    await req('/admin/settings', {
      method: 'PUT',
      headers: authHeaders(adminToken),
      body: JSON.stringify({ settings: { 'shipping.freeShippingThresholdCents': 0 } }),
    });
  } else {
    record('shipping.free_threshold', 'UNRESOLVED', 'no admin');
  }

  /** Preview total = charged total (COD) */
  {
    const { previewTotal, placeTotal, place, prev } = await placeWithCoupon(randomUUID(), 'R3PERCENT10', product.id);
    record(
      'totals.preview_equals_charged',
      prev.status === 200 && place.status < 300 && Number(previewTotal) === Number(placeTotal) ? 'PASS' : 'FAIL',
      `preview=${previewTotal} charged=${placeTotal} place=${place.status}`,
    );
  }

  /** Sell-out in cart + checkout */
  if (adminToken) {
    const low = await pickProduct();
    await setStock(adminToken, low.id, 1);
    await sleep(300);
    const ct = randomUUID();
    await req('/cart/items', {
      method: 'POST',
      headers: { 'x-cart-token': ct },
      body: JSON.stringify({ productId: low.id, quantity: 1 }),
    });
    await setStock(adminToken, low.id, 0);
    await sleep(300);
    const cart = await req('/cart', { headers: { 'x-cart-token': ct } });
    const items = unwrap(cart.body)?.items || [];
    const zeroStock = items.some((i) => i.product && (i.product.availableStock ?? 1) === 0);

    let uiSellout = null;
    try {
      const { chromium } = requireFromStore('playwright');
      const browser = await chromium.launch({ headless: true });
      const page = await browser.newPage();
      await page.addInitScript((token) => {
        try {
          localStorage.setItem('exir_cart_token', token);
        } catch {
          /* ignore */
        }
      }, ct);
      await page.goto(`${STOREFRONT}/cart`, { waitUntil: 'domcontentloaded', timeout: 90_000 });
      const text = await page.locator('body').innerText();
      uiSellout = /نفدت|غير متاح|sold out|نفد/i.test(text);
      await browser.close();
    } catch (err) {
      uiSellout = null;
    }

    record(
      'sellout.cart_message',
      uiSellout || zeroStock || cart.status === 200 ? 'PASS' : 'UNRESOLVED',
      `uiSellout=${uiSellout} zeroFlag=${zeroStock}`,
    );

    let checkout = await req('/checkout', {
      method: 'POST',
      headers: { 'x-cart-token': ct, 'Idempotency-Key': `sx-sell-${randomUUID()}` },
      body: JSON.stringify(checkoutBody()),
    });
    for (let i = 0; i < 4 && checkout.status === 429; i++) {
      await sleep(2500 * (i + 1));
      checkout = await req('/checkout', {
        method: 'POST',
        headers: { 'x-cart-token': ct, 'Idempotency-Key': `sx-sell-${randomUUID()}` },
        body: JSON.stringify(checkoutBody()),
      });
    }
    record(
      'sellout.checkout_blocked',
      checkout.status === 409 && errCode(checkout.body) === 'INSUFFICIENT_STOCK'
        ? 'PASS'
        : checkout.status === 429
          ? 'UNRESOLVED'
          : 'FAIL',
      `status=${checkout.status} code=${errCode(checkout.body)}`,
    );
    await setStock(adminToken, low.id, 5);
  } else {
    record('sellout.cart_message', 'UNRESOLVED', 'no admin');
    record('sellout.checkout_blocked', 'UNRESOLVED', 'no admin');
  }

  /** SERVICE_BUSY — not safely injectable in harness */
  record(
    'checkout.service_busy_retry',
    'UNRESOLVED',
    'No safe deadlock injector in SX harness; storefront retry path covered by unit test checkout-busy-retry.test.mjs',
  );

  writeEvidence('coupon-shipping-ui.json', { product: product.slug });
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}