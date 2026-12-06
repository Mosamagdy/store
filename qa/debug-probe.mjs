import { randomUUID } from 'node:crypto';

const API = 'http://127.0.0.1:3000/api/v1';

async function req(path, opts = {}) {
  const res = await fetch(API + path, {
    ...opts,
    headers: {
      'content-type': 'application/json',
      'x-requested-with': 'XMLHttpRequest',
      ...(opts.headers || {}),
    },
  });
  const j = await res.json().catch(() => null);
  return { status: res.status, body: j?.data ?? j, raw: j };
}

async function main() {
  const login = await req('/auth/login', {
    method: 'POST',
    body: JSON.stringify({
      email: 'admin@exir.test',
      password: 'R3-Admin-Passw0rd-NotPlaceholder!',
    }),
  });
  const admin = login.body?.accessToken || login.body?.tokens?.accessToken;
  console.log('admin login', login.status, !!admin);

  const products = (await req('/products?limit=50')).body;
  const list = Array.isArray(products) ? products : products.items || [];
  const p = list.find((x) => x.slug === 'r3-product-10');
  const p1 = list.find((x) => x.slug === 'r3-product-01');
  console.log('p1', p1?.id, 'avail', p1?.availableStock);

  for (const body of [
    { totalStock: 1 },
    { stock: 1 },
    { inventory: { totalStock: 1 } },
  ]) {
    const r = await req(`/admin/products/${p1.id}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${admin}` },
      body: JSON.stringify(body),
    });
    console.log('setStock', JSON.stringify(body), r.status, JSON.stringify(r.body).slice(0, 250));
  }

  // idempotency
  const key = `idem-${randomUUID()}`;
  const ct = randomUUID();
  await req('/cart/items', {
    method: 'POST',
    headers: { 'x-cart-token': ct },
    body: JSON.stringify({ productId: p.id, quantity: 1 }),
  });
  const body = {
    paymentMethod: 'COD',
    confirm: true,
    shippingAddress: { governorateCode: 'cairo', city: 'X', street: 'Y' },
    customer: { name: 'I', email: 'idem@exir.test', phone: '01011111111' },
  };
  const a = await req('/checkout', {
    method: 'POST',
    headers: { 'x-cart-token': ct, 'Idempotency-Key': key },
    body: JSON.stringify(body),
  });
  const b = await req('/checkout', {
    method: 'POST',
    headers: { 'x-cart-token': ct, 'Idempotency-Key': key },
    body: JSON.stringify(body),
  });
  console.log('idem a', a.status, a.body?.order?.id, 'replay', a.body?.replay);
  console.log('idem b', b.status, b.body?.order?.id, 'replay', b.body?.replay);

  // ONLINE
  const ct2 = randomUUID();
  await req('/cart/items', {
    method: 'POST',
    headers: { 'x-cart-token': ct2 },
    body: JSON.stringify({ productId: p.id, quantity: 1 }),
  });
  const online = await req('/checkout', {
    method: 'POST',
    headers: { 'x-cart-token': ct2, 'Idempotency-Key': `on-${randomUUID()}` },
    body: JSON.stringify({
      ...body,
      paymentMethod: 'ONLINE',
      customer: { name: 'O', email: 'online@exir.test', phone: '01022222222' },
    }),
  });
  console.log('online', online.status, Object.keys(online.body || {}));
  console.log('online excerpt', JSON.stringify(online.body).slice(0, 600));

  const paths = [
    '/admin/dashboard',
    '/admin/dashboard/overview',
    '/admin/dashboard/stats',
    '/admin/stats',
    '/admin/analytics',
    '/admin/reports/summary',
    '/admin/kpis',
    '/admin/metrics',
    '/admin/orders/stats',
  ];
  for (const path of paths) {
    const k = await req(path, { headers: { Authorization: `Bearer ${admin}` } });
    console.log('kpi', path, k.status);
  }

  // product get by slug
  const got = await req(`/products/${p1.slug}`);
  console.log('get product', got.status, got.body?.availableStock, Object.keys(got.body || {}).slice(0, 10));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
