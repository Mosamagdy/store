import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';

/** Isolated from realtime.spec.ts so burst 429s do not poison the shared client IP. */
const API = (process.env.E2E_API_URL || 'http://127.0.0.1:3000/api/v1').replace(/\/$/, '');
if (/:3001\b/.test(API)) throw new Error('REFUSING :3001');

const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL || 'admin@exir.test';
const ADMIN_PASSWORD =
  process.env.E2E_ADMIN_PASSWORD || 'R3-Admin-Passw0rd-NotPlaceholder!';

test('GET /products/:slug is rate-limited (not SkipThrottle): burst gets 429', async ({
  request,
}) => {
  const floodIp = `203.0.113.${1 + Math.floor(Math.random() * 200)}`;
  const login = await request.post(`${API}/auth/login`, {
    data: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
    headers: { 'x-requested-with': 'XMLHttpRequest' },
  });
  const body = await login.json();
  const token = body.data?.accessToken || body.data?.tokens?.accessToken;
  expect(token).toBeTruthy();
  const cats = await request
    .get(`${API}/admin/categories`, { headers: { Authorization: `Bearer ${token}` } })
    .then((r) => r.json());
  const categoryId = (cats.data || [])[0]?.id as string;
  const stamp = Date.now();
  const slug = `rt-thr-${stamp}-${randomUUID().slice(0, 6)}`;
  const created = await request.post(`${API}/admin/products`, {
    headers: {
      Authorization: `Bearer ${token}`,
      'x-requested-with': 'XMLHttpRequest',
    },
    data: {
      sku: `THR${stamp}`.slice(0, 20),
      slug,
      nameEn: `Throttle ${stamp}`,
      nameAr: `حد ${stamp}`,
      categoryId,
      basePriceCents: 1100,
      availableStock: 3,
      status: 'LIVE',
    },
  });
  expect(created.status()).toBeLessThan(300);

  const headers = { 'x-forwarded-for': floodIp };
  const ok = await request.get(`${API}/products/${slug}`, { headers });
  expect(ok.status()).toBe(200);

  const statuses: number[] = [];
  const burst = 1300;
  const batch = 100;
  for (let i = 0; i < burst; i += batch) {
    const chunk = await Promise.all(
      Array.from({ length: Math.min(batch, burst - i) }, () =>
        request.get(`${API}/products/${slug}`, { headers }).then((r) => r.status()),
      ),
    );
    statuses.push(...chunk);
    if (statuses.some((s) => s === 429)) break;
  }
  expect(statuses.filter((s) => s === 200 || s === 304).length).toBeGreaterThan(10);
  expect(statuses.some((s) => s === 429)).toBeTruthy();
});
