import { createHmac } from 'node:crypto';
import {
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
} from '@prisma/client';
import { ErrorCodes } from '../src/common/exceptions/error-codes.js';
import {
  closeTestApp,
  createTestApp,
  loginToken,
  type TestApp,
} from './setup/test-app.js';
import { prepareDatabase } from './setup/db.js';
import { TEST_PASSWORD, createUser, uniqueEmail } from './setup/factories/user.factory.js';
import { createProduct } from './setup/factories/product.factory.js';
import { createOrder } from './setup/factories/order.factory.js';

/**
 * Unified Checkout over HTTP: create → checkout token → HMAC-verified callback →
 * order paid → stock dispatched. Runs against the real pipeline with the mock
 * provider selected through `PAYMENT_PROVIDER=mock`, so no gateway is contacted
 * while every production rule (guards, strict ValidationPipe, signature gate,
 * idempotency, compare-and-set transitions) stays in force.
 *
 * The signature below is produced by an INDEPENDENT implementation of Paymob's
 * documented contract — the concatenated values of the listed transaction
 * fields, in the documented order, delivered as the `hmac` QUERY parameter. It
 * deliberately does not call `PaymobHmacService.signForTesting()`: a test that
 * signs with the code under test proves nothing about field order.
 *
 * NOTE: never executed in the authoring environment. `TEST_DATABASE_URL` is not
 * set here and the suite truncates every table, so this file is written for the
 * throwaway database only. See docs/VERIFICATION.md.
 */

/** Stand-in credential for the test database. Not a real secret. */
const HMAC_SECRET = 'e2e-paymob-hmac-secret';

/** Paymob's documented signing order, transcribed independently. */
const SIGNED_FIELDS = [
  'amount_cents',
  'created_at',
  'currency',
  'error_occured',
  'has_parent_transaction',
  'id',
  'integration_id',
  'is_3d_secure',
  'is_auth',
  'is_capture',
  'is_refunded',
  'is_standalone_payment',
  'is_voided',
  'order.id',
  'owner',
  'pending',
  'source_data.pan',
  'source_data.sub_type',
  'source_data.type',
  'success',
] as const;

type Obj = Record<string, unknown>;

function readPath(obj: Obj, path: string): unknown {
  let current: unknown = obj;
  for (const key of path.split('.')) {
    if (current === null || typeof current !== 'object') return undefined;
    current = (current as Record<string, unknown>)[key];
  }
  return current;
}

function sign(obj: Obj): string {
  const text = SIGNED_FIELDS.map((field) => String(readPath(obj, field))).join('');
  return createHmac('sha512', HMAC_SECRET).update(text).digest('hex');
}

let transactionSequence = 0;

/** One transaction object per delivery: ids must be unique or they dedupe. */
function transactionObj(
  paymentId: string,
  amountCents: number,
  overrides: Obj = {},
): Obj {
  transactionSequence += 1;
  return {
    amount_cents: amountCents,
    created_at: '2026-11-01T12:00:00.000Z',
    currency: 'EGP',
    error_occured: false,
    has_parent_transaction: false,
    id: 7_000_000 + transactionSequence,
    integration_id: 4405,
    is_3d_secure: false,
    is_auth: false,
    is_capture: true,
    is_refunded: false,
    is_standalone_payment: false,
    is_voided: false,
    order: { id: 3_998_621_00 + transactionSequence, merchant_order_id: paymentId },
    owner: 'https://connect.paymob.com/owner/3093460',
    pending: false,
    source_data: { pan: '512345XXXXXX2346', sub_type: 'visa', type: 'Card' },
    success: true,
    ...overrides,
  };
}

describe('payments (e2e)', () => {
  let ctx: TestApp;
  let token = '';
  let userId = '';
  let savedEnv: Record<string, string | undefined> = {};

  beforeAll(async () => {
    // Process env wins over `.env` inside ConfigModule, so the test can opt into
    // the mock provider and a known HMAC secret without touching any file.
    const keys = ['PAYMENT_PROVIDER', 'PAYMOB_HMAC_SECRET', 'APP_URL', 'PAYMOB_BASE_URL'];
    savedEnv = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
    process.env.PAYMENT_PROVIDER = 'mock';
    process.env.PAYMOB_HMAC_SECRET = HMAC_SECRET;
    process.env.APP_URL = 'http://localhost:3000';
    delete process.env.PAYMOB_BASE_URL;

    ctx = await createTestApp();
    await prepareDatabase(ctx.prisma);

    const { user, password } = await createUser(ctx.prisma, { email: uniqueEmail('pay') });
    userId = user.id;
    token = await loginToken(ctx, user.email, password);
  }, 120_000);

  afterAll(async () => {
    await closeTestApp(ctx);
    // Other suites may share this jest worker process: leave no payment env behind.
    for (const [key, value] of Object.entries(savedEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  /**
   * A payable online order with its stock already reserved. The factory inserts
   * rows directly, so the reservation that checkout normally performs has to be
   * reflected by hand — `AWAITING_PAYMENT -> PREPARING` dispatches reserved
   * units and refuses to if `reservedStock < quantity`.
   */
  async function newOnlineOrder(quantity = 1) {
    const product = await createProduct(ctx.prisma, { stock: quantity });
    await ctx.prisma.product.update({
      where: { id: product.id },
      data: { availableStock: 0, reservedStock: quantity },
    });
    return createOrder(ctx.prisma, {
      userId,
      items: [{ product, quantity }],
      status: OrderStatus.AWAITING_PAYMENT,
      paymentMethod: PaymentMethod.ONLINE,
      paymentStatus: PaymentStatus.PENDING,
    });
  }

  const create = (body: Record<string, unknown>) =>
    ctx.http.post(`${ctx.prefix}/payments/paymob/create`).set('Authorization', `Bearer ${token}`).send(body);

  const status = (orderId: string) =>
    ctx.http.get(`${ctx.prefix}/payments/paymob/status/${orderId}`).set('Authorization', `Bearer ${token}`);

  const deliver = (obj: Obj, hmac?: string) =>
    ctx.http
      .post(`${ctx.prefix}/payments/paymob/webhook`)
      .query(hmac === undefined ? { hmac: sign(obj) } : hmac === '' ? {} : { hmac })
      .send({ obj, type: 'payment_operation_processed' });

  /** Starts an attempt through the API and returns its freshly created row. */
  async function startAttempt(orderId: string) {
    const response = await create({ orderId }).expect(201);
    const paymentId = (response.body as { data: { paymentId: string } }).data.paymentId;
    const payment = await ctx.prisma.payment.findUniqueOrThrow({ where: { id: paymentId } });
    return { response, paymentId, payment };
  }

  describe('POST /payments/paymob/create', () => {
    it('refuses an unauthenticated caller', async () => {
      await ctx.http.post(`${ctx.prefix}/payments/paymob/create`).send({ orderId: 'x' }).expect(401);
    });

    it('creates one PENDING attempt and returns the checkout token', async () => {
      const order = await newOnlineOrder();
      const { response, payment } = await startAttempt(order.id);
      const data = (response.body as { data: Record<string, unknown> }).data;

      expect(data.status).toBe('STARTED');
      expect(data.provider).toBe('mock');
      expect(typeof data.checkoutUrl).toBe('string');
      expect(order.totalCents).toBeGreaterThan(0);

      expect(payment).toMatchObject({
        orderId: order.id,
        status: PaymentStatus.PENDING,
        amountCents: order.totalCents,
        currency: 'EGP',
        provider: 'mock',
      });
      // Ids are stamped only after the provider answers (Q1: nothing inside a tx).
      expect(payment.providerRef).toContain('mock_');
      expect(payment.paymobTransactionId).toBeNull();
    });

    it('takes the amount from the order row, never from the body', async () => {
      const order = await newOnlineOrder(2);
      const response = await ctx.http
        .post(`${ctx.prefix}/payments/paymob/create`)
        .set('Authorization', `Bearer ${token}`)
        .send({ orderId: order.id, amountCents: 1, currency: 'USD' })
        .expect(400);
      expect(response.body.error.code).toBe(ErrorCodes.VALIDATION_FAILED);

      const { payment } = await startAttempt(order.id);
      expect(payment.amountCents).toBe(order.totalCents);
      expect(payment.currency).toBe('EGP');
    });

    it('refuses a cash-on-delivery order', async () => {
      const product = await createProduct(ctx.prisma);
      const order = await createOrder(ctx.prisma, {
        userId,
        items: [{ product }],
        paymentMethod: PaymentMethod.COD,
      });
      const response = await create({ orderId: order.id }).expect(400);
      expect(response.body.error.code).toBe(ErrorCodes.ORDER_NOT_PAYABLE);
      expect(await ctx.prisma.payment.count({ where: { orderId: order.id } })).toBe(0);
    });

    it('hides someone else’s order as a not-found', async () => {
      const other = await createUser(ctx.prisma, { email: uniqueEmail('other') });
      const product = await createProduct(ctx.prisma);
      const theirs = await createOrder(ctx.prisma, {
        userId: other.user.id,
        items: [{ product }],
        paymentMethod: PaymentMethod.ONLINE,
      });
      const response = await create({ orderId: theirs.id }).expect(404);
      expect(response.body.error.code).toBe(ErrorCodes.PAYMENT_ORDER_NOT_FOUND);
    });

    it('supersedes the previous PENDING attempt on retry', async () => {
      const order = await newOnlineOrder();
      const first = await startAttempt(order.id);
      const second = await startAttempt(order.id);

      expect(await ctx.prisma.payment.findUniqueOrThrow({ where: { id: first.paymentId } })).toMatchObject({
        status: PaymentStatus.FAILED,
        failureReason: 'SUPERSEDED',
      });
      expect(second.payment.status).toBe(PaymentStatus.PENDING);
      expect(await ctx.prisma.payment.count({ where: { orderId: order.id } })).toBe(2);
    });

    it('rejects a non-uuid orderId before touching the database', async () => {
      await create({ orderId: 'not-a-uuid' }).expect(400);
    });
  });

  describe('POST /payments/paymob/webhook', () => {
    it('is public, unthrottled and rejects a forged signature', async () => {
      const order = await newOnlineOrder();
      const { paymentId } = await startAttempt(order.id);
      const obj = transactionObj(paymentId, order.totalCents);

      const forged = await deliver(obj, '0'.repeat(128)).expect(401);
      expect(forged.body.error.code).toBe(ErrorCodes.PAYMENT_SIGNATURE_INVALID);

      const unsigned = await deliver(obj, '').expect(401);
      expect(unsigned.body.error.code).toBe(ErrorCodes.PAYMENT_SIGNATURE_INVALID);

      // A signature over the raw JSON body must not verify: Paymob signs values.
      const bodySigned = await deliver(
        obj,
        createHmac('sha512', HMAC_SECRET).update(JSON.stringify({ obj })).digest('hex'),
      ).expect(401);
      expect(bodySigned.body.error.code).toBe(ErrorCodes.PAYMENT_SIGNATURE_INVALID);

      expect(await ctx.prisma.payment.findUniqueOrThrow({ where: { id: paymentId } })).toMatchObject({
        status: PaymentStatus.PENDING,
      });
    });

    it('accepts a correctly signed success and pays the order end to end', async () => {
      const order = await newOnlineOrder();
      const { paymentId } = await startAttempt(order.id);
      const txnId = 7_000_101;
      const obj = transactionObj(paymentId, order.totalCents, { id: txnId });

      const response = await deliver(obj).expect(200);
      expect((response.body as { data: { handled: boolean } }).data.handled).toBe(true);

      expect(await ctx.prisma.order.findUniqueOrThrow({ where: { id: order.id } })).toMatchObject({
        paymentStatus: PaymentStatus.PAID,
        status: OrderStatus.PREPARING,
      });
      const payment = await ctx.prisma.payment.findUniqueOrThrow({ where: { id: paymentId } });
      expect(payment).toMatchObject({ status: PaymentStatus.PAID, paymobTransactionId: String(txnId) });
      expect(payment.paidAt).toBeInstanceOf(Date);

      // Stock actually moved, so the money-critical transition is real.
      const items = await ctx.prisma.orderItem.findMany({ where: { orderId: order.id } });
      const product = await ctx.prisma.product.findUniqueOrThrow({
        where: { id: String(items[0].productId) },
      });
      expect(product.reservedStock).toBe(0);
      expect(product.soldCount).toBe(items[0].quantity);

      // Secrets and full card data never reach the stored callback.
      const stored = JSON.stringify(payment.rawWebhook);
      expect(stored).not.toContain('auth_token');
      expect(stored).not.toContain('512345XXXXXX2346');

      expect(
        await ctx.prisma.auditLog.count({ where: { entityId: order.id, action: 'UPDATE' } }),
      ).toBeGreaterThan(0);
    });

    it('treats a redelivery of the same transaction as a no-op', async () => {
      const order = await newOnlineOrder();
      const { paymentId } = await startAttempt(order.id);
      const obj = transactionObj(paymentId, order.totalCents, { id: 7_000_202 });

      await deliver(obj).expect(200);
      const replay = await deliver(obj).expect(200);
      expect((replay.body as { data: { reason?: string } }).data.reason).toBe('DUPLICATE');

      expect(await ctx.prisma.payment.count({ where: { orderId: order.id, status: PaymentStatus.PAID } })).toBe(1);
      expect(await ctx.prisma.order.findUniqueOrThrow({ where: { id: order.id } })).toMatchObject({
        status: OrderStatus.PREPARING,
      });
    });

    it('accepts a success that arrives for a superseded attempt (rule a)', async () => {
      const order = await newOnlineOrder();
      const first = await startAttempt(order.id);
      await startAttempt(order.id);

      const obj = transactionObj(first.paymentId, order.totalCents, { id: 7_000_303 });
      const response = await deliver(obj).expect(200);
      expect((response.body as { data: { handled: boolean } }).data.handled).toBe(true);

      expect(await ctx.prisma.payment.findUniqueOrThrow({ where: { id: first.paymentId } })).toMatchObject({
        status: PaymentStatus.PAID,
      });
      expect((await ctx.prisma.payment.findUniqueOrThrow({ where: { id: first.paymentId } })).failureReason).toBeNull();
      expect(await ctx.prisma.order.findUniqueOrThrow({ where: { id: order.id } })).toMatchObject({
        paymentStatus: PaymentStatus.PAID,
      });

      // Reviving erases the row's own failure marker, so the state it was found
      // in has to survive somewhere: the audit entry records it before the clear.
      const revival = await ctx.prisma.auditLog.findFirst({
        where: { entityId: first.paymentId, action: 'PAYMENT_ATTEMPT_REVIVED' },
      });
      expect(revival).not.toBeNull();
      expect(revival?.before).toMatchObject({
        status: PaymentStatus.FAILED,
        failureReason: 'SUPERSEDED',
      });
    });

    it('records a second paid transaction for review instead of losing it (rule a)', async () => {
      const order = await newOnlineOrder();
      const { paymentId } = await startAttempt(order.id);
      await deliver(transactionObj(paymentId, order.totalCents, { id: 7_000_404 })).expect(200);

      // A different transaction for an order that is already paid.
      const other = transactionObj(paymentId, order.totalCents, { id: 7_000_405 });
      const response = await deliver(other).expect(200);
      expect((response.body as { data: { reason?: string } }).data.reason).toBe('DOUBLE_PAID');

      expect(await ctx.prisma.order.findUniqueOrThrow({ where: { id: order.id } })).toMatchObject({
        paymentStatus: PaymentStatus.PAID,
        status: OrderStatus.PREPARING,
      });
      expect(
        await ctx.prisma.auditLog.count({ where: { entityId: order.id, action: 'DOUBLE_PAYMENT_REVIEW' } }),
      ).toBe(1);
    });

    it('leaves every state alone for a pending callback, then still accepts the final success (rule b)', async () => {
      const order = await newOnlineOrder();
      const { paymentId } = await startAttempt(order.id);
      const txnId = 7_000_506;
      const pendingObj = transactionObj(paymentId, order.totalCents, {
        id: txnId,
        pending: true,
        success: false,
      });

      const before = await ctx.prisma.payment.count({ where: { orderId: order.id } });
      const beforeAudit = await ctx.prisma.auditLog.count({ where: { entityId: order.id } });
      const response = await deliver(pendingObj).expect(200);
      expect((response.body as { data: { handled: boolean; reason?: string } }).data).toMatchObject({
        handled: false,
        reason: 'PENDING',
      });

      const untouched = await ctx.prisma.payment.findUniqueOrThrow({ where: { id: paymentId } });
      expect(untouched.status).toBe(PaymentStatus.PENDING);
      expect(untouched.failureReason).toBeNull();
      // The transaction id is not consumed yet, so the final delivery cannot be
      // mistaken for a duplicate of this intermediate one.
      expect(untouched.paymobTransactionId).toBeNull();
      expect(await ctx.prisma.payment.count({ where: { orderId: order.id } })).toBe(before);
      expect(await ctx.prisma.auditLog.count({ where: { entityId: order.id } })).toBe(beforeAudit);
      expect(await ctx.prisma.order.findUniqueOrThrow({ where: { id: order.id } })).toMatchObject({
        paymentStatus: PaymentStatus.PENDING,
        status: OrderStatus.AWAITING_PAYMENT,
      });

      await deliver(transactionObj(paymentId, order.totalCents, { id: txnId })).expect(200);
      expect(await ctx.prisma.order.findUniqueOrThrow({ where: { id: order.id } })).toMatchObject({
        paymentStatus: PaymentStatus.PAID,
      });
    });

    it('never rewrites a paid payment when a void arrives (rule c)', async () => {
      const order = await newOnlineOrder();
      const { paymentId } = await startAttempt(order.id);
      await deliver(transactionObj(paymentId, order.totalCents, { id: 7_000_607 })).expect(200);

      const voidObj = transactionObj(paymentId, order.totalCents, {
        id: 7_000_608,
        is_voided: true,
        success: false,
      });
      const response = await deliver(voidObj).expect(200);
      expect((response.body as { data: { reason?: string } }).data.reason).toBe('REVERSED');

      expect(await ctx.prisma.payment.findUniqueOrThrow({ where: { id: paymentId } })).toMatchObject({
        status: PaymentStatus.PAID,
      });
      expect(await ctx.prisma.order.findUniqueOrThrow({ where: { id: order.id } })).toMatchObject({
        paymentStatus: PaymentStatus.PAID,
      });
      expect(
        await ctx.prisma.auditLog.count({ where: { entityId: paymentId, action: 'PAYMENT_REVERSAL_NOTICE' } }),
      ).toBe(1);
    });

    it('flags an amount mismatch for review without paying or failing it (rule d)', async () => {
      const order = await newOnlineOrder();
      const { paymentId } = await startAttempt(order.id);
      const txnId = 7_000_709;
      const short = transactionObj(paymentId, order.totalCents - 500, { id: txnId });

      const response = await deliver(short).expect(200);
      expect((response.body as { data: { handled: boolean; reason?: string } }).data).toMatchObject({
        handled: false,
        reason: 'AMOUNT_MISMATCH',
      });

      const payment = await ctx.prisma.payment.findUniqueOrThrow({ where: { id: paymentId } });
      expect(payment.status).toBe(PaymentStatus.PENDING);
      // The transaction id and a readable reason are kept so a human can act.
      expect(payment.paymobTransactionId).toBe(String(txnId));
      expect(payment.failureReason).toContain('AMOUNT_MISMATCH');
      expect(await ctx.prisma.order.findUniqueOrThrow({ where: { id: order.id } })).toMatchObject({
        paymentStatus: PaymentStatus.PENDING,
        status: OrderStatus.AWAITING_PAYMENT,
      });
      expect(
        await ctx.prisma.auditLog.count({ where: { entityId: order.id, action: 'PAYMENT_REVIEW_REQUIRED' } }),
      ).toBe(1);
    });

    it('flags a currency mismatch the same way', async () => {
      const order = await newOnlineOrder();
      const { paymentId } = await startAttempt(order.id);
      const response = await deliver(
        transactionObj(paymentId, order.totalCents, { id: 7_000_810, currency: 'USD' }),
      ).expect(200);
      expect((response.body as { data: { reason?: string } }).data.reason).toBe('CURRENCY_MISMATCH');
      expect(await ctx.prisma.order.findUniqueOrThrow({ where: { id: order.id } })).toMatchObject({
        paymentStatus: PaymentStatus.PENDING,
      });
    });

    it('accepts a numeric currency id as the same currency', async () => {
      const order = await newOnlineOrder();
      const { paymentId } = await startAttempt(order.id);
      // Paymob reports currency as its internal id in some deliveries (832 = EGP);
      // treating that as a mismatch would reject real money.
      const response = await deliver(
        transactionObj(paymentId, order.totalCents, { id: 7_000_811, currency: 832 }),
      ).expect(200);
      expect((response.body as { data: { handled: boolean } }).data.handled).toBe(true);
    });

    it('fails only the attempt when the payment was declined', async () => {
      const order = await newOnlineOrder();
      const { paymentId } = await startAttempt(order.id);
      const declined = transactionObj(paymentId, order.totalCents, {
        id: 7_000_812,
        success: false,
        is_capture: false,
      });

      const response = await deliver(declined).expect(200);
      expect((response.body as { data: { reason?: string } }).data.reason).toBe('PAYMENT_FAILED');
      expect(await ctx.prisma.payment.findUniqueOrThrow({ where: { id: paymentId } })).toMatchObject({
        status: PaymentStatus.FAILED,
        failureReason: 'PROVIDER_REPORTED_FAILURE',
      });
      // Still payable: the customer can try again inside the window.
      expect(await ctx.prisma.order.findUniqueOrThrow({ where: { id: order.id } })).toMatchObject({
        paymentStatus: PaymentStatus.PENDING,
        status: OrderStatus.AWAITING_PAYMENT,
      });
      await startAttempt(order.id);
    });

    it('drops a verified callback that addresses no known attempt', async () => {
      const product = await createProduct(ctx.prisma);
      const order = await createOrder(ctx.prisma, {
        userId,
        items: [{ product }],
        paymentMethod: PaymentMethod.COD,
      });
      // Nothing was ever started for a cash order, so the delivery routes to no
      // payment row at all: it is acknowledged and dropped (a 500 would make the
      // gateway retry a dead delivery forever) and nothing is created.
      const response = await deliver(
        transactionObj('00000000-0000-4000-8000-000000000000', order.totalCents, { id: 7_000_813 }),
      ).expect(200);
      expect((response.body as { data: { reason?: string } }).data.reason).toBe('ORDER_NOT_FOUND');
      expect(await ctx.prisma.payment.count({ where: { orderId: order.id } })).toBe(0);
    });
  });

  describe('GET /payments/paymob/status/:orderId', () => {
    it('returns the attempt history without internal ownership fields', async () => {
      const order = await newOnlineOrder();
      const { paymentId } = await startAttempt(order.id);
      await deliver(transactionObj(paymentId, order.totalCents, { id: 7_000_914 })).expect(200);

      const response = await status(order.id).expect(200);
      const data = (response.body as { data: Record<string, unknown> }).data;
      expect(data).toMatchObject({ id: order.id, paymentStatus: PaymentStatus.PAID });
      expect(data.userId).toBeUndefined();
      expect(data.payments).toBeInstanceOf(Array);
      expect((data.payments as unknown[]).length).toBe(1);
      expect(JSON.stringify(data)).not.toContain(userId);
    });

    it('is a not-found for someone else’s order and needs a token', async () => {
      const other = await createUser(ctx.prisma, { email: uniqueEmail('peek') });
      const product = await createProduct(ctx.prisma);
      const theirs = await createOrder(ctx.prisma, {
        userId: other.user.id,
        items: [{ product }],
        paymentMethod: PaymentMethod.ONLINE,
      });
      await status(theirs.id).expect(404);
      await ctx.http.get(`${ctx.prefix}/payments/paymob/status/${theirs.id}`).expect(401);
    });

    it('rejects a malformed order id', async () => {
      await status('llama').expect(400);
    });
  });

  it('never echoes the fixture password in an error envelope', async () => {
    const response = await create({ orderId: 'not-a-uuid' }).expect(400);
    expect(JSON.stringify(response.body)).not.toContain(TEST_PASSWORD);
  });
});
