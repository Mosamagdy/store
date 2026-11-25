import { ErrorCodes } from '../src/common/exceptions/error-codes.js';
import { closeTestApp, createTestApp, loginToken, type TestApp } from './setup/test-app.js';
import { prepareDatabase } from './setup/db.js';
import { TEST_PASSWORD, createAdmin, createUser, uniqueEmail } from './setup/factories/user.factory.js';
import { createDraftProduct, createProduct } from './setup/factories/product.factory.js';
import { createOrder } from './setup/factories/order.factory.js';

/**
 * Who may see what: default-deny authentication, role enforcement on every
 * admin surface, order ownership, and what the API refuses to say.
 * Covers required scenarios 1, 2, 13 and 14.
 */
describe('security (e2e)', () => {
  let ctx: TestApp;
  let customerToken: string;
  let adminToken: string;

  beforeAll(async () => {
    ctx = await createTestApp();
    await prepareDatabase(ctx.prisma);

    const customer = await createUser(ctx.prisma);
    customerToken = await loginToken(ctx, customer.user.email, customer.password);
    const admin = await createAdmin(ctx.prisma, { password: TEST_PASSWORD });
    adminToken = await loginToken(ctx, admin.user.email, TEST_PASSWORD);
  }, 120_000);

  afterAll(async () => {
    await closeTestApp(ctx);
  });

  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

  describe('public surface', () => {
    it('serves the catalog without any credentials', async () => {
      const response = await ctx.http.get(`${ctx.prefix}/products`).expect(200);
      expect(Array.isArray(response.body.data)).toBe(true);
    });

    it('answers the health check', async () => {
      const response = await ctx.http.get(`${ctx.prefix}/health`).expect(200);
      expect(response.body.status).toBe('ok');
    });

    it('never exposes a draft product through the public catalog', async () => {
      const draft = await createDraftProduct(ctx.prisma);
      await ctx.http.get(`${ctx.prefix}/products/${draft.id}`).expect(404);
      await ctx.http.get(`${ctx.prefix}/products/${draft.slug}`).expect(404);
    });
  });

  describe('administrative routes', () => {
    const adminRoutes = [
      '/admin/products',
      '/admin/orders',
      '/admin/customers',
      '/admin/categories',
      '/admin/coupons',
      '/admin/dashboard',
    ];

    it.each(adminRoutes)('%s requires authentication', async (route) => {
      const response = await ctx.http.get(`${ctx.prefix}${route}`).expect(401);
      expect(response.body.error.code).toBe(ErrorCodes.UNAUTHORIZED);
    });

    it.each(adminRoutes)('%s rejects a customer token', async (route) => {
      const response = await ctx.http
        .get(`${ctx.prefix}${route}`)
        .set(bearer(customerToken))
        .expect(403);
      expect(response.body.error.code).toBe(ErrorCodes.FORBIDDEN);
    });

    it.each(adminRoutes)('%s answers an administrator', async (route) => {
      await ctx.http.get(`${ctx.prefix}${route}`).set(bearer(adminToken)).expect(200);
    });
  });

  describe('order ownership', () => {
    it('lets the buyer read their own order and stops everyone else', async () => {
      const buyer = await createUser(ctx.prisma);
      const other = await createUser(ctx.prisma);
      const product = await createProduct(ctx.prisma);
      const order = await createOrder(ctx.prisma, {
        userId: buyer.user.id,
        items: [{ product, quantity: 1 }],
      });

      const buyerToken = await loginToken(ctx, buyer.user.email, buyer.password);
      const otherToken = await loginToken(ctx, other.user.email, other.password);

      const mine = await ctx.http.get(`${ctx.prefix}/orders/${order.id}`).set(bearer(buyerToken)).expect(200);
      expect(JSON.stringify(mine.body)).toContain(order.orderNumber);

      // Another signed-in customer must not read it either.
      const stolen = await ctx.http
        .get(`${ctx.prefix}/orders/${order.id}`)
        .set(bearer(otherToken))
        .expect(403);
      expect(stolen.body.error.code).toBe(ErrorCodes.FORBIDDEN);
      expect(JSON.stringify(stolen.body)).not.toContain(order.orderNumber);

      await ctx.http.get(`${ctx.prefix}/orders/${order.id}`).expect(401);
    });

    it('reports an unknown id as not found rather than as forbidden', async () => {
      const response = await ctx.http
        .get(`${ctx.prefix}/orders/3f2504e0-4f89-11d3-9a0c-0305e82c1234`)
        .set(bearer(customerToken))
        .expect(404);
      expect(response.body.error.code).toBe(ErrorCodes.NOT_FOUND);
    });
  });

  describe('input validation', () => {
    it('rejects a field the profile DTO does not declare', async () => {
      const response = await ctx.http
        .patch(`${ctx.prefix}/me`)
        .set(bearer(customerToken))
        .send({ name: 'Ok', role: 'ADMIN' })
        .expect(400);
      expect(response.body.error.code).toBe(ErrorCodes.VALIDATION_FAILED);
    });

    it('rejects a malformed uuid path parameter', async () => {
      await ctx.http.get(`${ctx.prefix}/orders/not-a-uuid`).set(bearer(customerToken)).expect(400);
    });
  });

  describe('rate limiting', () => {
    it('throttles the public order-tracking endpoint', async () => {
      const body = { orderNumber: 'EX-99999', email: uniqueEmail('track') };
      for (let i = 0; i < 10; i += 1) {
        const response = await ctx.http.post(`${ctx.prefix}/orders/track`).send(body);
        expect(response.status).toBeLessThan(500);
      }
      const throttled = await ctx.http.post(`${ctx.prefix}/orders/track`).send(body).expect(429);
      expect(throttled.body.error.code).toBe(ErrorCodes.THROTTLING);
    });
  });

  describe('sensitive data', () => {
    it('does not return password hashes or token hashes to an administrator', async () => {
      await createUser(ctx.prisma, { email: uniqueEmail('listed') });
      const response = await ctx.http
        .get(`${ctx.prefix}/admin/customers`)
        .set(bearer(adminToken))
        .expect(200);

      const serialized = JSON.stringify(response.body);
      expect(serialized).not.toContain('passwordHash');
      expect(serialized).not.toContain('tokenHash');
    });
  });
});
