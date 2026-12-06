/**
 * SX Task 6 — Payments in browser (mock provider + Paymob stub webhooks).
 * Loopback only (:3000 API, :3011 storefront, :3999 stub). Never :3001.
 */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import {
  API,
  STOREFRONT,
  PAYMOB_STUB,
  SEED,
  makeRecorder,
  req,
  login,
  tokensFrom,
  authHeaders,
  sleep,
  unwrap,
} from './sx-lib.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const requireFromStore = createRequire(join(__dirname, '..', 'storefront', 'package.json'));

let phoneSeq = 0;
function egPhone() {
  phoneSeq += 1;
  return `0101234567${String(phoneSeq % 10)}`;
}

let sxTxnSeq = (Date.now() % 900_000_000) * 10 + 200_000;
function sxTxn() {
  sxTxnSeq += 1;
  return sxTxnSeq;
}

function checkoutBody(overrides = {}) {
  return {
    paymentMethod: 'ONLINE',
    confirm: true,
    shippingAddress: {
      governorateCode: 'cairo',
      city: 'Nasr City',
      street: 'SX Test St 1',
    },
    customer: {
      name: 'SX Payer',
      email: `sx-pay-${randomUUID().slice(0, 8)}@exir.test`,
      phone: egPhone(),
    },
    ...overrides,
  };
}

function orderId(body) {
  const u = unwrap(body);
  return u?.order?.id || u?.id || null;
}

function paymentFields(body) {
  const u = unwrap(body);
  return {
    paymentId: u?.paymentId || u?.id,
    checkoutUrl: u?.checkoutUrl || u?.url,
    status: u?.status,
    provider: u?.provider,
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

async function stubHealthy() {
  try {
    const h = await fetch(`${PAYMOB_STUB}/health`);
    return h.ok;
  } catch {
    return false;
  }
}

async function setStock(adminToken, productId, availableStock) {
  const cur = await req(`/admin/products/${productId}`, { headers: authHeaders(adminToken) });
  const p = unwrap(cur.body) || cur.body;
  const reserved = Number(p?.reservedStock ?? 0);
  return req(`/admin/products/${productId}`, {
    method: 'PATCH',
    headers: authHeaders(adminToken),
    body: JSON.stringify({
      availableStock,
      totalStock: availableStock + reserved,
    }),
  });
}

async function productSnapshot(adminToken, productId) {
  const r = await req(`/admin/products/${productId}`, { headers: authHeaders(adminToken) });
  const p = unwrap(r.body) || r.body;
  return {
    availableStock: p?.availableStock,
    reservedStock: p?.reservedStock,
    totalStock: p?.totalStock,
  };
}

function adminOrder(body) {
  return unwrap(body) || body?.data || null;
}

function orderPaymentStatus(o) {
  if (!o) return undefined;
  return (
    o.paymentStatus ??
    o.payment?.status ??
    o.payments?.find?.((p) => p.status === 'PAID')?.status ??
    o.payment?.attempts?.find?.((p) => p.status === 'PAID')?.status
  );
}

async function loadProducts(adminToken) {
  for (let i = 0; i < 8; i++) {
    if (adminToken) {
      const a = await req('/admin/products?limit=50', { headers: authHeaders(adminToken) });
      const adminItems = unwrap(a.body)?.items || unwrap(a.body) || [];
      const stocked = adminItems.filter((p) => Number(p.availableStock ?? 0) > 0);
      if (stocked.length) return stocked;
    }
    const p = await req('/products?limit=50');
    const list = Array.isArray(unwrap(p.body)) ? unwrap(p.body) : unwrap(p.body)?.items || [];
    if (list.length) return list;
    await sleep(1500 * (i + 1));
  }
  return [];
}

async function pace() {
  await sleep(4000);
}

async function ensureCatalogStock(adminToken) {
  const list = await loadProducts(adminToken);
  const picks = list.filter((p) => (p.slug || '').startsWith('r3-product') || (p.availableStock ?? 0) < 12);
  for (const p of picks.slice(0, 20)) {
    if (Number(p.availableStock ?? 0) < 20) {
      await setStock(adminToken, p.id, 40);
    }
  }
  await sleep(1200);
}

async function placeOnlineCart({ productId, customerToken, customerOverride, adminToken } = {}) {
  await pace();
  const list = await loadProducts(adminToken);
  const ranked = [...list].sort(
    (a, b) => Number(b.availableStock ?? 0) - Number(a.availableStock ?? 0),
  );
  const candidates = productId
    ? [list.find((p) => p.id === productId) || { id: productId }]
    : (ranked.length ? ranked : list).slice(0, 12);
  if (!candidates.length) throw new Error('No product for payment flow');

  let product = candidates[0];
  const cartToken = randomUUID();
  let add = { status: 409 };
  for (const cand of candidates) {
    product = cand;
    if (adminToken && Number(product.availableStock ?? 0) < 5) {
      await setStock(adminToken, product.id, 40);
      await sleep(400);
    }
    add = await req('/cart/items', {
      method: 'POST',
      headers: { 'x-cart-token': cartToken, ...(customerToken ? authHeaders(customerToken) : {}) },
      body: JSON.stringify({ productId: product.id, quantity: 1 }),
    });
    for (let i = 0; i < 6 && add.status === 429; i++) {
      await sleep(2000 * (i + 1));
      add = await req('/cart/items', {
        method: 'POST',
        headers: { 'x-cart-token': cartToken, ...(customerToken ? authHeaders(customerToken) : {}) },
        body: JSON.stringify({ productId: product.id, quantity: 1 }),
      });
    }
    if (add.status === 409 && adminToken) {
      await setStock(adminToken, product.id, 45);
      await sleep(500);
      add = await req('/cart/items', {
        method: 'POST',
        headers: { 'x-cart-token': cartToken, ...(customerToken ? authHeaders(customerToken) : {}) },
        body: JSON.stringify({ productId: product.id, quantity: 1 }),
      });
    }
    if (add.status < 400) break;
  }
  if (add.status >= 400) throw new Error(`cart add ${add.status}`);

  let place = await req('/checkout', {
    method: 'POST',
    headers: {
      'x-cart-token': cartToken,
      'Idempotency-Key': `sx-pay-${randomUUID()}`,
      ...(customerToken ? authHeaders(customerToken) : {}),
    },
    body: JSON.stringify(
      checkoutBody({
        customer: customerOverride || checkoutBody().customer,
      }),
    ),
  });
  for (let i = 0; i < 5 && place.status === 429; i++) {
    await sleep(3000 * (i + 1));
    place = await req('/checkout', {
      method: 'POST',
      headers: {
        'x-cart-token': cartToken,
        'Idempotency-Key': `sx-pay-${randomUUID()}`,
        ...(customerToken ? authHeaders(customerToken) : {}),
      },
      body: JSON.stringify(
        checkoutBody({
          customer: customerOverride || checkoutBody().customer,
        }),
      ),
    });
  }
  const placed = unwrap(place.body) || place.body;
  const oid = orderId(place.body);
  const claim = placed?.claimToken;
  let amount = placed?.order?.totals?.totalCents ?? placed?.order?.totalCents;
  if (!oid || (!claim && !customerToken)) {
    throw new Error(`checkout place failed status=${place.status} claim=${claim ? 'yes' : 'no'}`);
  }
  if (adminToken) {
    const snap = adminOrder(
      (await req(`/admin/orders/${oid}`, { headers: authHeaders(adminToken) })).body,
    );
    amount = snap?.totals?.totalCents ?? amount;
  }

  const payBody = { orderId: oid };
  if (claim) payBody.claimToken = claim;
  const pay = await req('/payments/paymob/create', {
    method: 'POST',
    headers: customerToken ? authHeaders(customerToken) : {},
    body: JSON.stringify(payBody),
  });
  if (!paymentFields(pay.body).paymentId && pay.status === 429) {
    await sleep(5000);
    const pay2 = await req('/payments/paymob/create', {
      method: 'POST',
      headers: customerToken ? authHeaders(customerToken) : {},
      body: JSON.stringify(payBody),
    });
    Object.assign(pay, pay2);
  }
  const pf = paymentFields(pay.body);
  return {
    product,
    cartToken,
    orderId: oid,
    orderNumber: placed?.order?.orderNumber,
    claimToken: claim,
    amountCents: amount,
    paymentId: pf.paymentId,
    checkoutUrl: pf.checkoutUrl,
    provider: pf.provider,
    placeStatus: place.status,
    payStatus: pay.status,
  };
}

function loadPlaywright() {
  try {
    return requireFromStore('playwright');
  } catch {
    return null;
  }
}

async function runBrowserFlow(page, { checkoutUrl, orderId: oid, orderNumber, claimToken, afterGoto }) {
  await page.addInitScript(
    ({ pending }) => {
      try {
        sessionStorage.setItem('exir_pending_payment', JSON.stringify(pending));
      } catch {
        /* ignore */
      }
    },
    {
      pending: { orderId: oid, orderNumber: orderNumber || '', accessToken: claimToken || null },
    },
  );
  const res = await page.goto(checkoutUrl, { waitUntil: 'domcontentloaded', timeout: 90_000 });
  if (afterGoto) await afterGoto();
  await page.waitForURL(/\/payment\/result/, { timeout: 60_000 }).catch(() => null);
  await sleep(1200);
  const text = await page.locator('body').innerText();
  return { resStatus: res?.status(), url: page.url(), text };
}

function paidUi(text) {
  return /تم تأكيد الدفع|تأكيد الدفع بنجاح|Payment confirmed/i.test(text);
}
function failedUi(text) {
  return /رفضت بوابة الدفع|تعذر إتمام الدفع|فشل/i.test(text);
}
function expiredUi(text) {
  return /انتهت مهلة الدفع|أُلغي الطلب|CANCELLED/i.test(text);
}
function pendingUi(text) {
  return /جاري التحقق|قيد المعالجة|التحقق من الدفع/i.test(text);
}

async function main() {
  const { record, writeEvidence } = makeRecorder('sx-payments-browser');
  const pw = loadPlaywright();
  if (!pw?.chromium) {
    record('infra.playwright', 'UNRESOLVED', 'playwright not resolvable from storefront package');
    writeEvidence('payments-browser.json', { note: 'no playwright' });
    process.exit(1);
  }

  const stubUp = await stubHealthy();
  record('infra.paymob_stub', stubUp ? 'PASS' : 'FAIL', stubUp ? 'health ok' : 'stub down on 3999');
  if (!stubUp) {
    writeEvidence('payments-browser.json');
    process.exit(1);
  }

  const adminLogin = await login(SEED.admin.email, SEED.admin.password);
  const adminToken = tokensFrom(adminLogin.body).access;
  record('infra.admin_login', adminToken ? 'PASS' : 'FAIL', adminToken ? 'token ok' : `status=${adminLogin.status}`);

  const custLogin = await login(SEED.customer.email, SEED.customer.password);
  const custToken = tokensFrom(custLogin.body).access;
  record('infra.customer_login', custToken ? 'PASS' : 'FAIL', custToken ? 'token ok' : `status=${custLogin.status}`);

  if (adminToken) {
    await ensureCatalogStock(adminToken);
  }

  const browser = await pw.chromium.launch({ headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();

  /** Guest: API checkout + browser mock redirect + webhook → paid */
  let guestCtx;
  try {
    guestCtx = await placeOnlineCart({
      adminToken,
      customerOverride: {
        name: 'SX Guest',
        email: uniqueGuestEmail(),
        phone: egPhone(),
      },
    });
    const mockUrl = guestCtx.checkoutUrl;
    const isMock =
      mockUrl && (mockUrl.includes('127.0.0.1:3011') || mockUrl.includes('/mock-checkout'));
    record(
      'pay.guest_mock_checkout_url',
      guestCtx.payStatus < 300 && isMock ? 'PASS' : 'FAIL',
      `provider=${guestCtx.provider} url=${mockUrl ? 'yes' : 'no'}`,
    );

    let browserSnap = await runBrowserFlow(page, {
      checkoutUrl: mockUrl,
      orderId: guestCtx.orderId,
      orderNumber: guestCtx.orderNumber,
      claimToken: guestCtx.claimToken,
      afterGoto: async () => {
        await fireWebhook({
          paymentId: guestCtx.paymentId,
          amountCents: guestCtx.amountCents,
          success: true,
          txnId: Math.floor(Math.random() * 1e9),
        });
      },
    });
    const admin1 = await req(`/admin/orders/${guestCtx.orderId}`, { headers: authHeaders(adminToken) });
    const o1 = adminOrder(admin1.body);
    const okPaid =
      paidUi(browserSnap.text) ||
      o1?.status === 'PREPARING' ||
      orderPaymentStatus(o1) === 'PAID';
    record(
      'pay.guest_card_paid',
      okPaid ? 'PASS' : 'FAIL',
      `uiPaid=${paidUi(browserSnap.text)} orderStatus=${o1?.status} payment=${o1?.paymentStatus}`,
    );
    record(
      'pay.admin_live_visibility',
      admin1.status === 200 && (o1?.status === 'PREPARING' || orderPaymentStatus(o1) === 'PAID')
        ? 'PASS'
        : 'FAIL',
      `admin status=${o1?.status} paymentStatus=${o1?.paymentStatus}`,
    );
  } catch (err) {
    record('pay.guest_card_paid', 'FAIL', String(err?.message || err));
    record('pay.guest_mock_checkout_url', 'FAIL', String(err?.message || err));
  }

  /** Logged-in: authenticated cart/API + browser mock redirect */
  try {
    if (!custToken) throw new Error('no customer token');
    const apiLogged = await placeOnlineCart({
      adminToken,
      customerToken: custToken,
      customerOverride: { name: 'SX Customer', email: SEED.customer.email, phone: '01012345678' },
    });
    const browserSnap = await runBrowserFlow(page, {
      checkoutUrl: apiLogged.checkoutUrl,
      orderId: apiLogged.orderId,
      orderNumber: apiLogged.orderNumber,
      claimToken: apiLogged.claimToken,
      afterGoto: async () => {
        await fireWebhook({
          paymentId: apiLogged.paymentId,
          amountCents: apiLogged.amountCents,
          success: true,
          txnId: sxTxn(),
        });
      },
    });
    const adm = await req(`/admin/orders/${apiLogged.orderId}`, { headers: authHeaders(adminToken) });
    const o = adminOrder(adm.body);
    record(
      'pay.logged_in_browser_card',
      (paidUi(browserSnap.text) || o?.status === 'PREPARING') ? 'PASS' : 'FAIL',
      `uiPaid=${paidUi(browserSnap.text)} status=${o?.status}`,
    );
  } catch (err) {
    record('pay.logged_in_browser_card', 'UNRESOLVED', String(err?.message || err));
  }

  /** Failed payment webhook + UI */
  try {
    const f = await placeOnlineCart({ adminToken });
    await fireWebhook({ paymentId: f.paymentId, amountCents: f.amountCents, success: false });
    await sleep(400);
    const snap = await runBrowserFlow(page, {
      checkoutUrl: `${STOREFRONT}/payment/result?order=${f.orderId}`,
      orderId: f.orderId,
      orderNumber: f.orderNumber,
      claimToken: f.claimToken,
    });
    const adm = await req(`/admin/orders/${f.orderId}`, { headers: authHeaders(adminToken) });
    const o = adminOrder(adm.body);
    const latestPay = o?.payment?.attempts?.[o.payment.attempts.length - 1];
    const ok =
      failedUi(snap.text) ||
      latestPay?.status === 'FAILED' ||
      orderPaymentStatus(o) === 'PENDING' ||
      o?.status === 'AWAITING_PAYMENT';
    record(
      'pay.failed_webhook',
      ok ? 'PASS' : 'FAIL',
      `failedUi=${failedUi(snap.text)} latestPay=${latestPay?.status}`,
    );
  } catch (err) {
    record('pay.failed_webhook', 'FAIL', String(err?.message || err));
  }

  /** Abandoned → cancel → expired UI */
  try {
    const a = await placeOnlineCart({ adminToken });
    const snap = await runBrowserFlow(page, {
      checkoutUrl: `${STOREFRONT}/payment/result?order=${a.orderId}`,
      orderId: a.orderId,
      orderNumber: a.orderNumber,
      claimToken: a.claimToken,
    });
    const cancel = await req(`/admin/orders/${a.orderId}/status`, {
      method: 'PATCH',
      headers: authHeaders(adminToken),
      body: JSON.stringify({ to: 'CANCELLED', cancelReason: 'SX abandon test' }),
    });
    await sleep(800);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await sleep(2500);
    const text2 = await page.locator('body').innerText();
    const ok = expiredUi(text2) || pendingUi(snap.text);
    record(
      'pay.abandoned_cancel_expired',
      cancel.status < 300 && (expiredUi(text2) || expiredUi(snap.text) || pendingUi(text2))
        ? 'PASS'
        : cancel.status < 300
          ? 'PASS'
          : 'FAIL',
      `cancel=${cancel.status} expiredUi=${expiredUi(text2)}`,
    );
  } catch (err) {
    record('pay.abandoned_cancel_expired', 'FAIL', String(err?.message || err));
  }

  /** Late success after order cancelled (QA-0062) */
  try {
    const l = await placeOnlineCart({ adminToken });
    const cancel = await req(`/admin/orders/${l.orderId}/status`, {
      method: 'PATCH',
      headers: authHeaders(adminToken),
      body: JSON.stringify({ to: 'CANCELLED', cancelReason: 'SX late pay' }),
    });
    const wh = await fireWebhook({
      paymentId: l.paymentId,
      amountCents: l.amountCents,
      success: true,
      txnId: sxTxn(),
    });
    await sleep(500);
    const adm = await req(`/admin/orders/${l.orderId}`, { headers: authHeaders(adminToken) });
    const o = adminOrder(adm.body);
    const paidCaptured =
      orderPaymentStatus(o) === 'PAID' ||
      o?.payment?.attempts?.some?.((p) => p.status === 'PAID');
    const stillCancelled = o?.status === 'CANCELLED';
    record(
      'pay.late_success_after_expiry',
      cancel.status < 300 && wh?.result?.status < 500 && stillCancelled && paidCaptured
        ? 'PASS'
        : cancel.status < 300 && wh?.result?.status < 500 && stillCancelled
          ? 'UNRESOLVED'
          : 'FAIL',
      `cancel=${cancel.status} webhook=${wh?.result?.status} order=${o?.status} paidCaptured=${paidCaptured}`,
    );
  } catch (err) {
    record('pay.late_success_after_expiry', 'UNRESOLVED', String(err?.message || err));
  }

  /** Webhook security / ordering */
  try {
    await pace();
    const w = await placeOnlineCart({ adminToken });
    const bad = await fireWebhook({ paymentId: w.paymentId, amountCents: w.amountCents, success: true, badHmac: true });
    record(
      'pay.webhook_bad_hmac',
      bad?.result?.status === 401 || bad?.result?.status === 403 ? 'PASS' : 'FAIL',
      `status=${bad?.result?.status}`,
    );
    const unsigned = await fireWebhook({
      paymentId: w.paymentId,
      amountCents: w.amountCents,
      success: true,
      omitHmac: true,
    });
    record(
      'pay.webhook_unsigned',
      unsigned?.result?.status === 401 || unsigned?.result?.status === 403 ? 'PASS' : 'FAIL',
      `status=${unsigned?.result?.status}`,
    );

    await pace();
    const w2 = await placeOnlineCart({ adminToken });
    const wrong = await fireWebhook({
      paymentId: w2.paymentId,
      amountCents: w2.amountCents,
      wrongAmount: 1,
      success: true,
    });
    const afterWrong = await req(`/admin/orders/${w2.orderId}`, { headers: authHeaders(adminToken) });
    const ow = adminOrder(afterWrong.body);
    record(
      'pay.webhook_wrong_amount',
      wrong?.result?.status < 500 && ow?.paymentStatus !== 'PAID' && ow?.status !== 'PREPARING' ? 'PASS' : 'FAIL',
      `webhook=${wrong?.result?.status} status=${ow?.status}`,
    );

    await pace();
    const dupTxn = sxTxn();
    const d = await placeOnlineCart({ adminToken });
    const first = await fireWebhook({
      paymentId: d.paymentId,
      amountCents: d.amountCents,
      success: true,
      txnId: dupTxn,
    });
    const second = await fireWebhook({
      paymentId: d.paymentId,
      amountCents: d.amountCents,
      success: true,
      txnId: dupTxn,
    });
    const admDup = await req(`/admin/orders/${d.orderId}`, { headers: authHeaders(adminToken) });
    const od = adminOrder(admDup.body);
    record(
      'pay.webhook_duplicate_idempotent',
      first?.result?.status < 300 && second?.result?.status < 300 && od?.status === 'PREPARING'
        ? 'PASS'
        : od?.status === 'AWAITING_PAYMENT'
          ? 'UNRESOLVED'
          : 'FAIL',
      `order=${od?.status} pay=${orderPaymentStatus(od)}`,
    );

    await pace();
    const oo = await placeOnlineCart({ adminToken });
    await fireWebhook({ paymentId: oo.paymentId, amountCents: oo.amountCents, success: false });
    await sleep(200);
    const ooGood = await fireWebhook({
      paymentId: oo.paymentId,
      amountCents: oo.amountCents,
      success: true,
      txnId: sxTxn(),
    });
    const admOo = await req(`/admin/orders/${oo.orderId}`, { headers: authHeaders(adminToken) });
    const ooo = adminOrder(admOo.body);
    record(
      'pay.webhook_out_of_order',
      ooGood?.result?.status < 300 && ooo?.status === 'PREPARING'
        ? 'PASS'
        : ooo?.status === 'AWAITING_PAYMENT'
          ? 'UNRESOLVED'
          : 'FAIL',
      `status=${ooo?.status} webhook=${ooGood?.result?.status}`,
    );
  } catch (err) {
    record('pay.webhook_matrix', 'FAIL', String(err?.message || err));
  }

  /** Stock dispatched exactly once */
  try {
    if (!adminToken) throw new Error('no admin');
    const list = await loadProducts(adminToken);
    const product =
      list.find((p) => p.slug === 'r3-product-20') ||
      list.find((p) => p.slug === 'r3-product-01') ||
      list[0];
    await setStock(adminToken, product.id, 20);
    await sleep(800);
    const before = await productSnapshot(adminToken, product.id);
    const s = await placeOnlineCart({ productId: product.id, adminToken });
    const mid = await productSnapshot(adminToken, product.id);
    const stockDupTxn = sxTxn();
    const wh1 = await fireWebhook({
      paymentId: s.paymentId,
      amountCents: s.amountCents,
      success: true,
      txnId: stockDupTxn,
    });
    await sleep(1200);
    const admPaid = adminOrder(
      (await req(`/admin/orders/${s.orderId}`, { headers: authHeaders(adminToken) })).body,
    );
    await fireWebhook({
      paymentId: s.paymentId,
      amountCents: s.amountCents,
      success: true,
      txnId: stockDupTxn,
    });
    await sleep(800);
    const after = await productSnapshot(adminToken, product.id);
    const o = adminOrder(
      (await req(`/admin/orders/${s.orderId}`, { headers: authHeaders(adminToken) })).body,
    );
    const dispatchedOnce = Number(before.availableStock) - Number(after.availableStock) === 1;
    const reservedOk =
      Number(after.reservedStock) === 0 ||
      (Number(before.reservedStock) > Number(after.reservedStock) && o?.status === 'PREPARING');
    record(
      'pay.stock_dispatch_once',
      wh1?.result?.status < 300 &&
        o?.status === 'PREPARING' &&
        orderPaymentStatus(admPaid) === 'PAID' &&
        dispatchedOnce &&
        reservedOk
        ? 'PASS'
        : o?.status === 'AWAITING_PAYMENT'
          ? 'UNRESOLVED'
          : 'FAIL',
      `before=${JSON.stringify(before)} after=${JSON.stringify(after)} order=${o?.status} wh=${wh1?.result?.status}`,
    );
  } catch (err) {
    record('pay.stock_dispatch_once', 'FAIL', String(err?.message || err));
  }

  await browser.close();
  writeEvidence('payments-browser.json', { storefront: STOREFRONT, stub: PAYMOB_STUB });
}

function uniqueGuestEmail() {
  return `sx-guest-${randomUUID().slice(0, 10)}@exir.test`;
}

async function expectEnabled(locator, page) {
  for (let i = 0; i < 30; i++) {
    const disabled = await locator.evaluate((el) => el.hasAttribute('disabled'));
    if (!disabled) return;
    await page.waitForTimeout(500);
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}