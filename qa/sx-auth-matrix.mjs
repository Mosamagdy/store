/**
 * Live auth matrix — writes qa/evidence/sx/auth-matrix.json
 */
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import {
  API,
  API_ROOT,
  SEED,
  __sxDir,
  authHeaders,
  loadInfra,
  login,
  loginCookie,
  makeRecorder,
  req,
  reqUrl,
  sleep,
  tokensFrom,
  uniqueEmail,
} from './sx-lib.mjs';

const require = createRequire(join(__sxDir, '../backend/package.json'));
const { PrismaClient } = require('@prisma/client');

async function placeGuestOrder() {
  const cartToken = randomUUID();
  const products = await req('/products?limit=20');
  const unwrapped = products.body?.data ?? products.body;
  const items = Array.isArray(unwrapped?.items)
    ? unwrapped.items
    : Array.isArray(unwrapped)
      ? unwrapped
      : [];
  const product =
    items.find((p) => (p.availableQuantity ?? p.stockLeft ?? 1) > 0 && p.id) || items[0] || null;
  if (!product?.id) return { claimToken: null, placeStatus: products.status, email: null, orderId: null };
  const add = await req('/cart/items', {
    method: 'POST',
    headers: { 'x-cart-token': cartToken },
    body: JSON.stringify({ productId: product.id, quantity: 1 }),
    noRetry: true,
  });
  if (add.status >= 400) {
    return { claimToken: null, placeStatus: add.status, email: null, orderId: null, detail: 'cart_add' };
  }
  const email = uniqueEmail('guest-claim');
  const place = await req('/checkout', {
    method: 'POST',
    headers: { 'x-cart-token': cartToken, 'Idempotency-Key': `sx-claim-${randomUUID()}` },
    body: JSON.stringify({
      paymentMethod: 'COD',
      confirm: true,
      shippingAddress: { governorateCode: 'cairo', city: 'Nasr City', street: 'SX Test' },
      customer: { name: 'SX Guest', email, phone: '01000000099' },
    }),
    noRetry: true,
  });
  const data = place.body?.data ?? place.body;
  return {
    claimToken: data?.claimToken || data?.order?.claimToken || null,
    email,
    orderId: data?.order?.id || data?.id || null,
    placeStatus: place.status,
    placeBody: data,
  };
}

async function tryAdminBlockCustomer(adminToken, customerId) {
  const attempts = [
    { method: 'PATCH', path: `/admin/customers/${customerId}`, body: { status: 'BLOCKED' } },
    { method: 'PATCH', path: `/admin/customers/${customerId}/status`, body: { status: 'BLOCKED' } },
    { method: 'POST', path: `/admin/customers/${customerId}/block`, body: {} },
    { method: 'PUT', path: `/admin/customers/${customerId}`, body: { status: 'BLOCKED' } },
  ];
  for (const a of attempts) {
    const r = await req(a.path, {
      method: a.method,
      headers: authHeaders(adminToken),
      body: JSON.stringify(a.body),
    });
    if (r.status >= 200 && r.status < 300) return { ok: true, via: `${a.method} ${a.path}`, status: r.status };
    if (r.status !== 404 && r.status !== 405) {
      return { ok: false, via: `${a.method} ${a.path}`, status: r.status, note: 'endpoint exists but did not block' };
    }
  }
  return { ok: false, via: null, status: 404 };
}

async function main() {
  const { record, writeEvidence } = makeRecorder('sx-auth-matrix');

  const email = uniqueEmail('register');
  const password = 'Sx-Register-Passw0rd-9!';
  const reg = await req('/auth/register', {
    method: 'POST',
    body: JSON.stringify({ email, name: 'SX Register', password }),
  });
  const regTok = tokensFrom(reg.body);
  record(
    'auth.register',
    (reg.status === 201 || reg.status === 200) && regTok.access ? 'PASS' : 'FAIL',
    `status=${reg.status} access=${!!regTok.access}`,
  );

  const log = await login(email, password);
  const t1 = tokensFrom(log.body);
  record('auth.login', log.status === 200 && t1.access ? 'PASS' : 'FAIL', `status=${log.status}`);

  const ref1 = await req('/auth/refresh', {
    method: 'POST',
    body: JSON.stringify({ refreshToken: t1.refresh }),
  });
  const t2 = tokensFrom(ref1.body);
  record(
    'auth.refresh.body',
    ref1.status === 200 && t2.refresh && t2.refresh !== t1.refresh ? 'PASS' : 'FAIL',
    `status=${ref1.status}`,
  );

  const reuseOld = await req('/auth/refresh', {
    method: 'POST',
    body: JSON.stringify({ refreshToken: t1.refresh }),
    noRetry: true,
  });
  const reuseNew = await req('/auth/refresh', {
    method: 'POST',
    body: JSON.stringify({ refreshToken: t2.refresh }),
    noRetry: true,
  });
  record(
    'auth.refresh.reuse_family',
    reuseOld.status === 401 && reuseNew.status === 401 ? 'PASS' : 'FAIL',
    `old=${reuseOld.status} new=${reuseNew.status}`,
  );

  const login2 = await login(email, password);
  const t3 = tokensFrom(login2.body);
  await req('/auth/logout', {
    method: 'POST',
    body: JSON.stringify({ refreshToken: t3.refresh }),
  });
  const afterLogout = await req('/auth/refresh', {
    method: 'POST',
    body: JSON.stringify({ refreshToken: t3.refresh }),
    noRetry: true,
  });
  record('auth.logout', afterLogout.status === 401 ? 'PASS' : 'FAIL', `refreshAfter=${afterLogout.status}`);

  const login3 = await login(email, password);
  const t4 = tokensFrom(login3.body);
  await login(email, password);
  const del = await req('/auth/sessions', {
    method: 'DELETE',
    headers: authHeaders(t4.access),
  });
  const afterAll = await req('/auth/refresh', {
    method: 'POST',
    body: JSON.stringify({ refreshToken: t4.refresh }),
    noRetry: true,
  });
  record(
    'auth.logout_all',
    del.status === 204 && afterAll.status === 401 ? 'PASS' : 'FAIL',
    `deleteSessions=${del.status} refresh=${afterAll.status}`,
  );

  const login4 = await login(email, password);
  const t5 = tokensFrom(login4.body);
  const newPw = 'Sx-New-Passw0rd-9!';
  const chg = await req('/me/password', {
    method: 'POST',
    headers: authHeaders(t5.access),
    body: JSON.stringify({ currentPassword: password, newPassword: newPw }),
  });
  const meAfter = await req('/me', { headers: authHeaders(t5.access) });
  const refAfterPw = await req('/auth/refresh', {
    method: 'POST',
    body: JSON.stringify({ refreshToken: t5.refresh }),
    noRetry: true,
  });
  record(
    'auth.password_change_revokes',
    chg.status === 200 && meAfter.status === 401 && refAfterPw.status === 401 ? 'PASS' : 'FAIL',
    `chg=${chg.status} me=${meAfter.status} refresh=${refAfterPw.status}`,
  );

  {
    const resetEmail = uniqueEmail('reset');
    const resetPw0 = 'Sx-Reset-Orig-Passw0rd!';
    const resetPw1 = 'Sx-Reset-New-Passw0rd!';
    const regR = await req('/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email: resetEmail, password: resetPw0, name: 'SX Reset' }),
    });
    const rt0 = tokensFrom(regR.body);
    const forgot = await req('/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email: resetEmail }),
      noRetry: true,
    });
    const resetToken =
      forgot.body?.resetToken || forgot.body?.data?.resetToken || null;
    const reset = resetToken
      ? await req('/auth/reset-password', {
          method: 'POST',
          body: JSON.stringify({ token: resetToken, newPassword: resetPw1 }),
          noRetry: true,
        })
      : { status: 0, body: null };
    const oldAccess = await req('/me', { headers: authHeaders(rt0.access) });
    const oldRefresh = await req('/auth/refresh', {
      method: 'POST',
      body: JSON.stringify({ refreshToken: rt0.refresh }),
      noRetry: true,
    });
    const loginNew = await login(resetEmail, resetPw1);
    const loginOld = await login(resetEmail, resetPw0);
    record(
      'auth.password_reset',
      forgot.status === 200 &&
        reset.status === 200 &&
        resetToken &&
        (oldAccess.status === 401 || oldAccess.status === 403) &&
        oldRefresh.status === 401 &&
        loginNew.status === 200 &&
        loginOld.status === 401
        ? 'PASS'
        : 'FAIL',
      `forgot=${forgot.status} reset=${reset.status} oldMe=${oldAccess.status} oldRt=${oldRefresh.status} loginNew=${loginNew.status} loginOld=${loginOld.status}`,
    );
  }

  const guestOrder = await placeGuestOrder();
  if (!guestOrder?.claimToken) {
    record('auth.claim_account', 'FAIL', `checkout failed status=${guestOrder?.placeStatus ?? 'n/a'}`);
  } else {
    const claim = await req('/auth/claim-account', {
      method: 'POST',
      body: JSON.stringify({
        claimToken: guestOrder.claimToken,
        email: guestOrder.email,
        password: 'Sx-Claim-Passw0rd-9!',
      }),
    });
    const ct = tokensFrom(claim.body);
    record(
      'auth.claim_account',
      (claim.status === 201 || claim.status === 200) && ct.access ? 'PASS' : 'FAIL',
      `status=${claim.status} order=${guestOrder.orderId || 'n/a'}`,
    );
  }

  const cookieLogin = await loginCookie(SEED.customer.email, SEED.customer.password);
  const cookieHeader = (cookieLogin.setCookies || []).join('; ');
  const hasRefresh = cookieHeader.includes('exir_refresh');
  const httpOnly = cookieHeader.toLowerCase().includes('httponly');
  record(
    'auth.cookie.login_setcookie',
    cookieLogin.status === 200 && hasRefresh && httpOnly ? 'PASS' : 'FAIL',
    `status=${cookieLogin.status} httpOnly=${httpOnly}`,
  );

  const badCookieRefresh = await reqUrl(`${API_ROOT}/api/v1/auth/refresh`, {
    method: 'POST',
    body: JSON.stringify({}),
    credentials: 'include',
    headers: { Cookie: cookieHeader, Origin: 'http://evil.example' },
    noRetry: true,
  });
  record(
    'auth.cookie.refresh_evil_origin',
    badCookieRefresh.status === 403 ? 'PASS' : 'FAIL',
    `status=${badCookieRefresh.status}`,
  );

  const okCookieRefresh = await reqUrl(`${API_ROOT}/api/v1/auth/refresh`, {
    method: 'POST',
    body: JSON.stringify({}),
    credentials: 'include',
    headers: {
      Cookie: cookieHeader,
      Origin: 'http://127.0.0.1:3011',
      'x-requested-with': 'XMLHttpRequest',
    },
    noRetry: true,
  });
  record(
    'auth.cookie.refresh_allowed',
    okCookieRefresh.status === 200 ? 'PASS' : 'FAIL',
    `status=${okCookieRefresh.status}`,
  );

  const blocked = await login(SEED.blocked.email, SEED.blocked.password);
  record(
    'auth.blocked_login',
    blocked.status === 401 || blocked.status === 403 ? 'PASS' : 'FAIL',
    `status=${blocked.status}`,
  );

  const adminLogin = await login(SEED.admin.email, SEED.admin.password);
  const adminTok = tokensFrom(adminLogin.body).access;
  const victimLogin = await login(SEED.customer2.email, SEED.customer2.password);
  const victimTok = tokensFrom(victimLogin.body);
  let victimId = unwrapId(victimLogin.body);
  const list = await req('/admin/customers?limit=50', { headers: authHeaders(adminTok) });
  const listData = list.body?.data ?? list.body;
  const customers = Array.isArray(listData?.items)
    ? listData.items
    : Array.isArray(listData)
      ? listData
      : [];
  const row = customers.find((c) => c.email === SEED.customer2.email);
  if (row?.id) victimId = row.id;

  const blockApi = await tryAdminBlockCustomer(adminTok, victimId);
  if (!blockApi.ok) {
    record('auth.admin_block_api', 'FAIL', 'admin customer block endpoint missing');
  } else {
    record('auth.admin_block_api', 'PASS', `${blockApi.via} status=${blockApi.status}`);
  }

  // With cache bust on block, rejection is immediate; also wait past TTL as safety.
  let victimMe = await req('/me', { headers: authHeaders(victimTok.access) });
  if (!(victimMe.status === 401 || victimMe.status === 403)) {
    await sleep(31_000);
    victimMe = await req('/me', { headers: authHeaders(victimTok.access) });
  }
  record(
    'auth.blocked_jwt_after_ttl',
    victimMe.status === 401 || victimMe.status === 403 ? 'PASS' : 'FAIL',
    `me=${victimMe.status} (bust or cache TTL ≤35s)`,
  );

  if (victimId && adminTok) {
    await req(`/admin/customers/${victimId}/status`, {
      method: 'PATCH',
      headers: authHeaders(adminTok),
      body: JSON.stringify({ status: 'ACTIVE' }),
    });
  }

  const staffLogin = await login(SEED.staff.email, SEED.staff.password);
  const staffTok = tokensFrom(staffLogin.body).access;
  const adminTok2 = tokensFrom(adminLogin.body).access;

  const products = await req('/products?limit=3');
  const prodData = products.body?.data ?? products.body;
  const p0 = (Array.isArray(prodData?.items) ? prodData.items : Array.isArray(prodData) ? prodData : [])[0];
  let categoryId = p0?.categoryId;
  if (!categoryId) {
    const cats = await req('/categories', { headers: authHeaders(adminTok2) });
    const catData = cats.body?.data ?? cats.body;
    const catList = Array.isArray(catData?.items) ? catData.items : Array.isArray(catData) ? catData : [];
    categoryId = catList[0]?.id;
  }
  const staffCreate = await req('/admin/products', {
    method: 'POST',
    headers: authHeaders(staffTok),
    body: JSON.stringify({
      sku: `SX-STAFF-${Date.now()}`,
      slug: `sx-staff-${Date.now()}`,
      nameEn: 'SX Staff',
      nameAr: 'ستاف',
      categoryId,
      basePriceCents: 100,
      availableStock: 1,
      status: 'DRAFT',
    }),
    noRetry: true,
  });
  record(
    'auth.staff_create_product',
    staffCreate.status === 403 || staffCreate.status === 401 ? 'PASS' : 'FAIL',
    `status=${staffCreate.status}`,
  );

  const adminCreate = await req('/admin/products', {
    method: 'POST',
    headers: authHeaders(adminTok2),
    body: JSON.stringify({
      sku: `SX-ADM-${Date.now()}`,
      slug: `sx-adm-${Date.now()}`,
      nameEn: 'SX Admin',
      nameAr: 'ادمن',
      categoryId,
      basePriceCents: 100,
      availableStock: 1,
      status: 'DRAFT',
    }),
    noRetry: true,
  });
  const createdId = (adminCreate.body?.data ?? adminCreate.body)?.id;
  record(
    'auth.admin_create_product',
    (adminCreate.status === 201 || adminCreate.status === 200) && createdId ? 'PASS' : 'FAIL',
    `status=${adminCreate.status} cat=${categoryId || 'none'}`,
  );

  if (createdId) {
    const staffDel = await req(`/admin/products/${createdId}`, {
      method: 'DELETE',
      headers: authHeaders(staffTok),
    });
    record(
      'auth.staff_delete_product',
      staffDel.status === 403 ? 'PASS' : 'FAIL',
      `status=${staffDel.status}`,
    );
    const adminDel = await req(`/admin/products/${createdId}?purge=true`, {
      method: 'DELETE',
      headers: authHeaders(adminTok2),
    });
    // 200 = purged/deleted; 409 = soft-delete blocked by relations (archive path) — both prove ADMIN-only reached the service
    record(
      'auth.admin_delete_product',
      adminDel.status === 200 || adminDel.status === 204 || adminDel.status === 409 ? 'PASS' : 'FAIL',
      `status=${adminDel.status}`,
    );
  }

  const orders = await req('/admin/orders?limit=5', { headers: authHeaders(adminTok2) });
  const ordData = orders.body?.data ?? orders.body;
  const ordList = Array.isArray(ordData?.items) ? ordData.items : Array.isArray(ordData) ? ordData : [];
  const ord = ordList.find((o) => o.status && o.status !== 'REFUNDED');
  if (ord?.id) {
    const staffRefund = await req(`/admin/orders/${ord.id}/status`, {
      method: 'PATCH',
      headers: authHeaders(staffTok),
      body: JSON.stringify({ to: 'REFUNDED', note: 'sx matrix' }),
    });
    record(
      'auth.staff_refund',
      staffRefund.status === 403 ? 'PASS' : 'FAIL',
      `status=${staffRefund.status}`,
    );
    const adminRefundTry = await req(`/admin/orders/${ord.id}/status`, {
      method: 'PATCH',
      headers: authHeaders(adminTok2),
      body: JSON.stringify({ to: 'REFUNDED', note: 'sx matrix admin probe' }),
    });
    record(
      'auth.admin_refund_allowed',
      adminRefundTry.status === 200 || adminRefundTry.status === 400 || adminRefundTry.status === 409
        ? 'PASS'
        : 'FAIL',
      `status=${adminRefundTry.status} (state machine may reject)`,
    );
  } else {
    record('auth.staff_refund', 'UNRESOLVED', 'no suitable order for refund probe');
    record('auth.admin_refund_allowed', 'UNRESOLVED', 'no order');
  }

  writeEvidence('auth-matrix.json');
}

function unwrapId(body) {
  const u = body?.data ?? body;
  return u?.user?.id || u?.id || null;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});