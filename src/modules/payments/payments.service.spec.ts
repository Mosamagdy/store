import { HttpStatus, Logger } from '@nestjs/common';
import { OrderStatus, PaymentMethod, PaymentStatus } from '@prisma/client';
import { AppException } from '../../common/exceptions/app.exception.js';
import { ErrorCodes } from '../../common/exceptions/error-codes.js';
import { PaymentsService } from './payments.service.js';
import type { StartPaymentResult } from './providers/payment-provider.interface.js';
import type { PaymobTransactionCallback } from './providers/paymob/paymob.types.js';

const ORDER_ID = '9b2cf1d4-7a55-4e0b-8d16-2c0f1a7b4e11';
const PAYMENT_ID = '3f2504e0-4f89-11d3-9a0c-0305e82c1234';
const TXN_ID = 555001;
const SIGNATURE = 'a-signature';

const STARTED: StartPaymentResult = {
  provider: 'paymob',
  checkoutUrl: 'https://accept.paymob.com/unifiedcheckout/?publicKey=pk&clientSecret=cs',
  clientSecret: 'cs',
  publicKey: 'pk',
  providerRef: 'pi_test_1',
  paymobOrderId: '399862108',
};

const customer = { id: 'user-1', email: 'buyer@example.com', role: 'CUSTOMER', isGuest: false };
const admin = { id: 'admin-1', email: 'root@example.com', role: 'ADMIN', isGuest: false };

function payableOrder(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: ORDER_ID,
    orderNumber: 'EX-00001',
    status: OrderStatus.AWAITING_PAYMENT,
    paymentMethod: PaymentMethod.ONLINE,
    paymentStatus: PaymentStatus.PENDING,
    totalCents: 25000,
    currency: 'EGP',
    expiresAt: new Date(Date.now() + 600_000),
    userId: 'user-1',
    guestEmail: 'buyer@example.com',
    receiverPhone: '01012345678',
    receiverName: 'Ahmed Hassan',
    addressSnapshot: {
      governorate: 'Cairo',
      city: 'Nasr City',
      street: 'Tahrir',
      building: '15',
      landmark: 'near the metro',
    },
    payments: [{ id: PAYMENT_ID, status: PaymentStatus.PENDING }],
    ...overrides,
  };
}

function paymentRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: PAYMENT_ID,
    orderId: ORDER_ID,
    amountCents: 25000,
    status: PaymentStatus.PENDING,
    failureReason: null,
    provider: 'paymob',
    ...overrides,
  };
}

/** A delivery shaped like the real callback: string amount, numeric ids, boolean flags. */
function transaction(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: TXN_ID,
    amount_cents: '25000',
    currency: 'EGP',
    created_at: '2026-11-01T12:00:00.000Z',
    integration_id: 4405,
    error_occured: false,
    has_parent_transaction: false,
    is_3d_secure: false,
    is_auth: false,
    is_capture: true,
    is_refunded: false,
    is_standalone_payment: false,
    is_voided: false,
    is_processed: true,
    owner: 4705,
    pending: false,
    success: true,
    order: { id: 399862108, merchant_order_id: PAYMENT_ID },
    source_data: { pan: '5100XXXXXXXX3194', sub_type: 'visa', type: 'card' },
    payment_key_claims: { extra: { paymentId: PAYMENT_ID, orderId: ORDER_ID } },
    ...overrides,
  };
}

function callback(obj: Record<string, unknown> | undefined): PaymobTransactionCallback {
  return (obj === undefined ? {} : { obj }) as PaymobTransactionCallback;
}

describe('PaymentsService', () => {
  let events: string[];
  let prisma: {
    order: { findUnique: jest.Mock; updateMany: jest.Mock };
    orderItem: { findMany: jest.Mock };
    product: { findFirst: jest.Mock };
    webhookEvent: { create: jest.Mock };
    payment: {
      findUnique: jest.Mock;
      findFirst: jest.Mock;
      create: jest.Mock;
      update: jest.Mock;
      updateMany: jest.Mock;
      findMany: jest.Mock;
    };
    $queryRaw: jest.Mock;
    tx: jest.Mock;
  };
  let status: { transition: jest.Mock };
  let provider: { name: string; isConfigured: jest.Mock; startPayment: jest.Mock };
  let mockProvider: {
    name: string;
    isEnabled: jest.Mock;
    isConfigured: jest.Mock;
    startPayment: jest.Mock;
  };
  let hmac: { isConfigured: jest.Mock; verify: jest.Mock };
  let notifications: { emit: jest.Mock };
  let audit: { log: jest.Mock };
  let tokens: { peekClaimToken: jest.Mock };
  let paymobClient: { fetchIntention: jest.Mock };
  let errorLog: jest.SpyInstance;
  let logSpy: jest.SpyInstance;
  let service: PaymentsService;

  beforeEach(() => {
    events = [];
    prisma = {
      order: {
        findUnique: jest.fn().mockResolvedValue(payableOrder()),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      orderItem: {
        findMany: jest.fn().mockResolvedValue([
          { productId: 'prod-1', quantity: 1 },
        ]),
      },
      product: {
        findFirst: jest.fn().mockResolvedValue({ availableStock: 5 }),
      },
      webhookEvent: {
        create: jest.fn().mockResolvedValue({ id: 'wh-1' }),
      },
      payment: {
        findUnique: jest
          .fn()
          .mockImplementation(async ({ where }: { where: { id: string } }) =>
            paymentRow({ id: where.id }),
          ),
        // No duplicate transaction and no paymobOrderId fallback by default.
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: PAYMENT_ID }),
        update: jest.fn().mockResolvedValue({ id: PAYMENT_ID }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findMany: jest.fn().mockResolvedValue([]),
      },
      $queryRaw: jest.fn().mockResolvedValue([{ id: ORDER_ID }]),
      // The service's transactions are short and local here; the point is that
      // nothing outside them can observe a half-written attempt.
      tx: jest.fn(async (fn: (tx: unknown) => Promise<unknown>) => {
        events.push('tx:start');
        const tx = {
          $queryRaw: prisma.$queryRaw,
          order: prisma.order,
          payment: prisma.payment,
        };
        try {
          return await fn(tx);
        } finally {
          events.push('tx:end');
        }
      }),
    };
    status = { transition: jest.fn().mockResolvedValue(undefined) };
    provider = {
      name: 'paymob',
      isConfigured: jest.fn().mockReturnValue(true),
      startPayment: jest.fn(async () => {
        events.push('provider');
        return STARTED;
      }),
    };
    // Off by default: these specs exercise the real gateway path.
    mockProvider = {
      name: 'mock',
      isEnabled: jest.fn().mockReturnValue(false),
      isConfigured: jest.fn().mockReturnValue(true),
      startPayment: jest.fn(),
    };
    hmac = {
      isConfigured: jest.fn().mockReturnValue(true),
      verify: jest.fn().mockReturnValue({ valid: true }),
    };
    notifications = { emit: jest.fn().mockResolvedValue(undefined) };
    audit = { log: jest.fn().mockResolvedValue(undefined) };
    errorLog = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    logSpy = jest
      .spyOn(Logger.prototype, 'log')
      .mockImplementation(() => undefined);
    tokens = { peekClaimToken: jest.fn().mockResolvedValue(null) };
    paymobClient = { fetchIntention: jest.fn().mockResolvedValue(null) };
    service = new PaymentsService(
      prisma as never,
      status as never,
      provider as never,
      mockProvider as never,
      hmac as never,
      notifications as never,
      audit as never,
      tokens as never,
      paymobClient as never,
      { publish: jest.fn().mockResolvedValue(undefined) } as never,
    );
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  /** Last `data` object handed to `payment.updateMany`. */
  function lastPaymentUpdateMany(): Record<string, unknown> {
    const calls = prisma.payment.updateMany.mock.calls;
    return (calls[calls.length - 1] as [{ data: Record<string, unknown> }])[0].data;
  }

  async function expectError(
    promise: Promise<unknown>,
  ): Promise<AppException> {
    const err = await promise.catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AppException);
    return err as AppException;
  }

  describe('createPayment', () => {
    it('reserves the attempt in a transaction that has committed before the gateway is called', async () => {
      // The gateway call must never run inside a database transaction: it can
      // outlive Prisma's interactive budget and hold one of very few pooler
      // connections, and a P2028 would lose a row whose intention really exists.
      await service.createPayment(ORDER_ID, customer as never);
      expect(events).toEqual(['tx:start', 'tx:end', 'provider']);
      expect(provider.startPayment).toHaveBeenCalledTimes(1);
    });

    it('locks the order row while reserving the attempt', async () => {
      await service.createPayment(ORDER_ID, customer as never);
      expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
      // Prisma's `sqltag` keeps the statement and its parameters apart, so the
      // order id can only be read from the raw object as a bound value.
      const query = prisma.$queryRaw.mock.calls[0][0] as { sql: string };
      expect(query.sql).toContain('FOR UPDATE');
      expect(query.sql).toContain('SELECT "id" FROM "Order" WHERE "id" = ?::uuid');
      expect(JSON.stringify(query)).toContain(ORDER_ID);
    });

    it('supersedes the previous PENDING attempt, then inserts a new one', async () => {
      await service.createPayment(ORDER_ID, customer as never);
      expect(prisma.payment.updateMany).toHaveBeenCalledWith({
        where: { orderId: ORDER_ID, status: PaymentStatus.PENDING },
        data: { status: PaymentStatus.FAILED, failureReason: 'SUPERSEDED' },
      });
      expect(prisma.payment.create).toHaveBeenCalledWith({
        data: {
          orderId: ORDER_ID,
          provider: 'paymob',
          amountCents: 25000,
          currency: 'EGP',
          status: PaymentStatus.PENDING,
        },
        select: { id: true },
      });
      // The row is created before the gateway has answered, so no provider ids
      // may be written at this point.
      expect(prisma.payment.create).not.toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ providerRef: expect.anything() }),
        }),
      );
    });

    it('stamps the intention ids after the gateway answers', async () => {
      const result = await service.createPayment(ORDER_ID, customer as never);
      expect(prisma.payment.update).toHaveBeenCalledWith({
        where: { id: PAYMENT_ID },
        data: { providerRef: 'pi_test_1', paymobOrderId: '399862108' },
      });
      expect(result).toMatchObject({
        status: 'STARTED',
        paymentId: PAYMENT_ID,
        checkoutUrl: STARTED.checkoutUrl,
        clientSecret: 'cs',
        providerRef: 'pi_test_1',
      });
      // The client secret is a response field only — it is never stored.
      expect(prisma.payment.update).not.toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ clientSecret: expect.anything() }),
        }),
      );
      expect(audit.log).toHaveBeenCalledWith(
        expect.objectContaining({ entity: 'Payment', action: 'CREATE' }),
      );
    });

    it('fails the attempt when the gateway call fails, and never stamps an id', async () => {
      provider.startPayment.mockRejectedValue(
        new AppException({
          code: ErrorCodes.PAYMENT_PROVIDER_UNAVAILABLE,
          message: 'Payment provider is unreachable',
          status: HttpStatus.SERVICE_UNAVAILABLE,
        }),
      );
      const err = await expectError(service.createPayment(ORDER_ID, customer as never));
      expect(err.getStatus()).toBe(HttpStatus.SERVICE_UNAVAILABLE);
      expect(prisma.payment.updateMany).toHaveBeenCalledWith({
        where: { id: PAYMENT_ID, status: PaymentStatus.PENDING },
        data: { status: PaymentStatus.FAILED, failureReason: 'PROVIDER_START_FAILED' },
      });
      expect(prisma.payment.update).not.toHaveBeenCalled();
    });

    it('hands the provider only server-side order data', async () => {
      await service.createPayment(ORDER_ID, customer as never);
      const arg = provider.startPayment.mock.calls[0][0] as Record<string, unknown>;
      expect(arg).toMatchObject({
        paymentId: PAYMENT_ID,
        orderId: ORDER_ID,
        orderNumber: 'EX-00001',
        amountCents: 25000,
        currency: 'EGP',
      });
      expect(arg.billing).toMatchObject({
        receiverName: 'Ahmed Hassan',
        email: 'buyer@example.com',
        phone: '01012345678',
      });
      const billing = arg.billing as Record<string, unknown>;
      expect(billing.address).toMatchObject({ governorate: 'Cairo' });
      // Seconds left in the order's own payment window.
      expect(arg.expiresInSeconds).toBeGreaterThan(590);
      expect(arg.expiresInSeconds).toBeLessThanOrEqual(600);
    });

    it('reports NOT_STARTED without credentials and writes no row', async () => {
      provider.isConfigured.mockReturnValue(false);
      await expect(service.createPayment(ORDER_ID, customer as never)).resolves.toEqual({
        status: 'NOT_STARTED',
        provider: 'paymob',
        message: expect.any(String),
      });
      expect(prisma.tx).not.toHaveBeenCalled();
      expect(prisma.payment.create).not.toHaveBeenCalled();
    });

    it('uses the mock provider only when it is explicitly enabled', async () => {
      mockProvider.isEnabled.mockReturnValue(true);
      mockProvider.startPayment.mockResolvedValue({
        ...STARTED,
        provider: 'mock',
        clientSecret: null,
        publicKey: null,
        paymobOrderId: null,
        providerRef: 'mock_1',
      });
      await service.createPayment(ORDER_ID, customer as never);
      expect(mockProvider.startPayment).toHaveBeenCalled();
      expect(provider.startPayment).not.toHaveBeenCalled();
    });

    it.each([
      ['a foreign order', payableOrder({ userId: 'someone-else' }), undefined, 404],
      ['a missing order', null, undefined, 404],
      [
        'a cash order',
        payableOrder({ paymentMethod: PaymentMethod.COD }),
        ErrorCodes.ORDER_NOT_PAYABLE,
        400,
      ],
      [
        'an already paid order',
        payableOrder({ paymentStatus: PaymentStatus.PAID }),
        ErrorCodes.ORDER_NOT_PAYABLE,
        400,
      ],
      [
        'a moved-on order',
        payableOrder({ status: OrderStatus.PREPARING }),
        ErrorCodes.ORDER_NOT_PAYABLE,
        400,
      ],
      [
        'an expired payment window',
        payableOrder({ expiresAt: new Date(Date.now() - 1) }),
        ErrorCodes.ORDER_EXPIRED,
        400,
      ],
    ] as const)(
      'refuses %s without touching the gateway',
      async (_label, order, code, status) => {
        prisma.order.findUnique.mockResolvedValue(order);
        const err = await expectError(service.createPayment(ORDER_ID, customer as never));
        expect(err.getStatus()).toBe(status);
        if (code) expect(err.code).toBe(code);
        expect(provider.startPayment).not.toHaveBeenCalled();
        expect(prisma.payment.create).not.toHaveBeenCalled();
      },
    );

    it('lets an admin pay for somebody else’s order', async () => {
      prisma.order.findUnique.mockResolvedValue(payableOrder({ userId: 'someone-else' }));
      await expect(service.createPayment(ORDER_ID, admin as never)).resolves.toMatchObject({
        status: 'STARTED',
      });
    });

    it('requires guest proof for a guest order without JWT', async () => {
      prisma.order.findUnique.mockResolvedValue(
        payableOrder({ userId: null, guestEmail: 'guest@example.com' }),
      );
      const err = await expectError(service.createPayment(ORDER_ID, undefined, {}));
      expect(err.getStatus()).toBe(404);
    });

    it('accepts claim token proof for a guest order', async () => {
      tokens.peekClaimToken.mockResolvedValue({ orderId: ORDER_ID, email: 'guest@example.com' });
      prisma.order.findUnique.mockResolvedValue(
        payableOrder({ userId: null, guestEmail: 'guest@example.com' }),
      );
      await expect(
        service.createPayment(ORDER_ID, undefined, { claimToken: 'a'.repeat(32) }),
      ).resolves.toMatchObject({ status: 'STARTED' });
    });

    it('accepts accessToken alias for guest orders (QA-0031)', async () => {
      tokens.peekClaimToken.mockResolvedValue({ orderId: ORDER_ID, email: 'guest@example.com' });
      prisma.order.findUnique.mockResolvedValue(
        payableOrder({ userId: null, guestEmail: 'guest@example.com' }),
      );
      await expect(
        service.createPayment(ORDER_ID, undefined, { accessToken: 'b'.repeat(32) }),
      ).resolves.toMatchObject({ status: 'STARTED' });
    });

    it('rejects contact proof on registered orders even with matching email (QA-0055)', async () => {
      prisma.order.findUnique.mockResolvedValue(
        payableOrder({
          userId: 'user-1',
          guestEmail: 'buyer@example.com',
          orderNumber: 'EX-00001-A7K3',
        }),
      );
      const err = await expectError(
        service.createPayment(ORDER_ID, undefined, {
          orderNumber: 'EX-00001-A7K3',
          email: 'buyer@example.com',
        }),
      );
      expect(err.getStatus()).toBe(404);
      expect(provider.startPayment).not.toHaveBeenCalled();
    });

    it('allows guest contact proof only when userId is null (QA-0055)', async () => {
      prisma.order.findUnique.mockResolvedValue(
        payableOrder({
          userId: null,
          guestEmail: 'guest@example.com',
          orderNumber: 'EX-00042-ZZ99',
        }),
      );
      await expect(
        service.createPayment(ORDER_ID, undefined, {
          orderNumber: 'EX-00042-ZZ99',
          email: 'guest@example.com',
        }),
      ).resolves.toMatchObject({ status: 'STARTED' });
    });
  });

  describe('webhook signature gate', () => {
    it('answers 503 when the HMAC secret is not configured', async () => {
      hmac.verify.mockReturnValue({ valid: false, reason: 'SECRET_NOT_CONFIGURED' });
      const err = await expectError(
        service.handlePaymobWebhook(SIGNATURE, callback(transaction())),
      );
      expect(err.code).toBe(ErrorCodes.PAYMENT_PROVIDER_UNAVAILABLE);
      expect(err.getStatus()).toBe(HttpStatus.SERVICE_UNAVAILABLE);
      expect(prisma.order.findUnique).not.toHaveBeenCalled();
    });

    it('answers 401 on a mismatch and reads no state', async () => {
      hmac.verify.mockReturnValue({ valid: false, reason: 'MISMATCH' });
      const err = await expectError(
        service.handlePaymobWebhook(SIGNATURE, callback(transaction())),
      );
      expect(err.code).toBe(ErrorCodes.PAYMENT_SIGNATURE_INVALID);
      expect(err.getStatus()).toBe(HttpStatus.UNAUTHORIZED);
      expect(prisma.$queryRaw).not.toHaveBeenCalled();
      expect(prisma.order.findUnique).not.toHaveBeenCalled();
      expect(prisma.payment.updateMany).not.toHaveBeenCalled();
    });

    it('passes the query signature and the obj to the verifier', async () => {
      const obj = transaction();
      await service.handlePaymobWebhook(SIGNATURE, callback(obj));
      expect(hmac.verify).toHaveBeenCalledWith(obj, SIGNATURE);
    });

    it('treats a body-carried signature as absent', async () => {
      hmac.verify.mockReturnValue({ valid: false, reason: 'NO_SIGNATURE' });
      const err = await expectError(
        service.handlePaymobWebhook(undefined, callback(transaction())),
      );
      expect(err.getStatus()).toBe(HttpStatus.UNAUTHORIZED);
    });
  });

  describe('webhook routing', () => {
    it('matches the attempt through special_reference first', async () => {
      await service.handlePaymobWebhook(SIGNATURE, callback(transaction()));
      expect(prisma.payment.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: PAYMENT_ID } }),
      );
    });

    it('falls back to the echoed extras when the merchant order id is empty', async () => {
      await service.handlePaymobWebhook(
        SIGNATURE,
        callback(
          transaction({ order: { id: 399862108, merchant_order_id: '' } }),
        ),
      );
      expect(prisma.payment.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: PAYMENT_ID } }),
      );
    });

    it('falls back to Paymob’s own order id', async () => {
      prisma.payment.findUnique.mockResolvedValue(null);
      prisma.payment.findFirst.mockResolvedValue({ id: PAYMENT_ID });
      await service.handlePaymobWebhook(
        SIGNATURE,
        callback(
          transaction({
            order: { id: 399862108, merchant_order_id: '' },
            payment_key_claims: { extra: {} },
          }),
        ),
      );
      expect(prisma.payment.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: { paymobOrderId: '399862108' } }),
      );
    });

    it('refuses to query a uuid column with provider text', async () => {
      // Passing "not-a-uuid" straight to Prisma raised a validation error, which
      // answered the gateway with a 500 and made it retry forever.
      await expect(
        service.handlePaymobWebhook(
          SIGNATURE,
          callback(
            transaction({
              order: { id: 1, merchant_order_id: 'not-a-uuid' },
              payment_key_claims: { extra: { paymentId: 'also-not-a-uuid' } },
            }),
          ),
        ),
      ).resolves.toEqual({ handled: false, reason: 'ORDER_NOT_FOUND' });
      expect(prisma.payment.findUnique).not.toHaveBeenCalled();
    });

    it('records an unroutable delivery without touching state', async () => {
      prisma.payment.findUnique.mockResolvedValue(null);
      await expect(
        service.handlePaymobWebhook(SIGNATURE, callback(transaction())),
      ).resolves.toEqual({ handled: false, reason: 'ORDER_NOT_FOUND' });
      expect(prisma.order.updateMany).not.toHaveBeenCalled();
      expect(prisma.payment.create).not.toHaveBeenCalled();
    });

    it('refuses a cash order outright', async () => {
      prisma.order.findUnique.mockResolvedValue(
        payableOrder({ paymentMethod: PaymentMethod.COD }),
      );
      await expect(
        service.handlePaymobWebhook(SIGNATURE, callback(transaction())),
      ).resolves.toEqual({ handled: false, reason: 'PAYMENT_METHOD_MISMATCH' });
      expect(prisma.tx).not.toHaveBeenCalled();
      expect(prisma.payment.updateMany).not.toHaveBeenCalled();
      expect(prisma.payment.create).not.toHaveBeenCalled();
      expect(audit.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'WEBHOOK_REJECTED' }),
      );
    });
  });

  describe('confirmation', () => {
    it('confirms once: compare-and-set, attempt revive, transition, notification', async () => {
      await expect(
        service.handlePaymobWebhook(SIGNATURE, callback(transaction())),
      ).resolves.toEqual({ handled: true, reason: 'PAID' });
      expect(prisma.tx).toHaveBeenCalledTimes(1);
      // Only an unpaid order still waiting for payment may flip.
      expect(prisma.order.updateMany).toHaveBeenCalledWith({
        where: {
          id: ORDER_ID,
          paymentStatus: PaymentStatus.PENDING,
          status: OrderStatus.AWAITING_PAYMENT,
        },
        data: { paymentStatus: PaymentStatus.PAID },
      });
      expect(prisma.payment.updateMany).toHaveBeenCalledWith({
        where: { id: PAYMENT_ID },
        data: expect.objectContaining({
          status: PaymentStatus.PAID,
          paymobTransactionId: String(TXN_ID),
          paidAt: expect.any(Date),
        }),
      });
      expect(status.transition).toHaveBeenCalledWith(
        ORDER_ID,
        OrderStatus.PREPARING,
        { type: 'SYSTEM' },
        expect.objectContaining({ expectedFrom: OrderStatus.AWAITING_PAYMENT }),
      );
      expect(notifications.emit).toHaveBeenCalledWith(
        'ORDER_PAID',
        expect.objectContaining({ orderNumber: 'EX-00001' }),
      );
      // The two lines an operator reads during a first live integration: the
      // delivery authenticated, and the order was confirmed by it.
      expect(logSpy).toHaveBeenCalledWith(
        expect.stringContaining('signature verified'),
      );
      expect(logSpy).toHaveBeenCalledWith(
        expect.stringContaining('payment confirmed for EX-00001'),
      );
    });

    it('accepts a late success on a superseded attempt (rule a)', async () => {
      // The customer paid on the checkout link they walked away from. The row was
      // closed as SUPERSEDED and the retry is still open, but the order is unpaid
      // and still waiting — so this money is real and is recorded as PAID.
      prisma.payment.findUnique.mockResolvedValue(
        paymentRow({ status: PaymentStatus.FAILED, failureReason: 'SUPERSEDED' }),
      );
      await expect(
        service.handlePaymobWebhook(SIGNATURE, callback(transaction())),
      ).resolves.toEqual({ handled: true, reason: 'PAID' });
      // Deliberately not filtered on status: a FAILED row has to be revivable.
      expect(prisma.payment.updateMany).toHaveBeenCalledWith({
        where: { id: PAYMENT_ID },
        data: expect.objectContaining({
          status: PaymentStatus.PAID,
          failureReason: null,
        }),
      });
      // Reviving clears the row's own record of why it failed, so the state it
      // was found in has to survive in the audit log.
      expect(audit.log).toHaveBeenCalledWith(
        expect.objectContaining({
          entity: 'Payment',
          entityId: PAYMENT_ID,
          action: 'PAYMENT_ATTEMPT_REVIVED',
          actorType: 'SYSTEM',
          before: {
            paymentId: PAYMENT_ID,
            status: PaymentStatus.FAILED,
            failureReason: 'SUPERSEDED',
          },
          after: expect.objectContaining({ status: 'PAID', failureReason: null }),
        }),
      );
    });

    it('does not write a revival entry for an attempt that was still open', async () => {
      await expect(
        service.handlePaymobWebhook(SIGNATURE, callback(transaction())),
      ).resolves.toEqual({ handled: true, reason: 'PAID' });
      expect(audit.log).not.toHaveBeenCalledWith(
        expect.objectContaining({ action: 'PAYMENT_ATTEMPT_REVIVED' }),
      );
    });

    it('records a second capture on an already paid order for manual refund (rule a)', async () => {
      prisma.order.findUnique.mockResolvedValue(
        payableOrder({ paymentStatus: PaymentStatus.PAID }),
      );
      prisma.order.updateMany.mockResolvedValue({ count: 0 });
      await expect(
        service.handlePaymobWebhook(SIGNATURE, callback(transaction())),
      ).resolves.toEqual({ handled: true, reason: 'DOUBLE_PAID' });
      expect(prisma.payment.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          orderId: ORDER_ID,
          provider: 'paymob',
          amountCents: 25000,
          status: PaymentStatus.PAID,
          paymobTransactionId: String(TXN_ID),
        }),
        select: { id: true },
      });
      expect(audit.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'DOUBLE_PAYMENT_REVIEW' }),
      );
      expect(errorLog).toHaveBeenCalledWith(
        expect.stringContaining('was paid twice'),
      );
      expect(status.transition).not.toHaveBeenCalled();
    });

    it('records money and flags manual refund when order already moved (QA-0062)', async () => {
      prisma.order.findUnique
        .mockResolvedValueOnce(
          payableOrder({ status: OrderStatus.CANCELLED, paymentStatus: PaymentStatus.PENDING }),
        )
        .mockResolvedValueOnce({
          paymentStatus: PaymentStatus.PENDING,
          status: OrderStatus.CANCELLED,
        });
      prisma.order.updateMany.mockResolvedValue({ count: 0 });
      prisma.product.findFirst.mockResolvedValue({ availableStock: 0 });
      await expect(
        service.handlePaymobWebhook(SIGNATURE, callback(transaction())),
      ).resolves.toEqual({ handled: true, reason: 'MANUAL_REFUND_REQUIRED' });
      expect(audit.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'MANUAL_REFUND_REQUIRED' }),
      );
      expect(status.transition).not.toHaveBeenCalled();
      expect(notifications.emit).not.toHaveBeenCalled();
    });

    it('still confirms success after expiresAt while order awaits payment (QA-0062)', async () => {
      prisma.order.findUnique.mockResolvedValue(
        payableOrder({ expiresAt: new Date(Date.now() - 60_000) }),
      );
      await expect(
        service.handlePaymobWebhook(SIGNATURE, callback(transaction())),
      ).resolves.toEqual({ handled: true, reason: 'PAID' });
      expect(status.transition).toHaveBeenCalled();
    });

    it('treats a redelivered transaction id as a no-op', async () => {
      prisma.payment.findFirst.mockResolvedValue({ id: 'earlier-row' });
      await expect(
        service.handlePaymobWebhook(SIGNATURE, callback(transaction())),
      ).resolves.toEqual({ handled: true, reason: 'DUPLICATE' });
      expect(prisma.order.updateMany).not.toHaveBeenCalled();
      expect(status.transition).not.toHaveBeenCalled();
    });

    it('flags manual refund when the order row has vanished mid-flight (QA-0062)', async () => {
      prisma.order.updateMany.mockResolvedValue({ count: 0 });
      // First read addresses the delivery, the re-read inside the transaction
      // finds nothing.
      prisma.order.findUnique
        .mockResolvedValueOnce(payableOrder())
        .mockResolvedValueOnce(null);
      await expect(
        service.handlePaymobWebhook(SIGNATURE, callback(transaction())),
      ).resolves.toEqual({ handled: true, reason: 'MANUAL_REFUND_REQUIRED' });
      expect(audit.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'MANUAL_REFUND_REQUIRED' }),
      );
      expect(status.transition).not.toHaveBeenCalled();
    });

    it('surfaces a rejected transition for reconciliation instead of swallowing it', async () => {
      status.transition.mockRejectedValue(new Error('cancelled concurrently'));
      await expect(
        service.handlePaymobWebhook(SIGNATURE, callback(transaction())),
      ).rejects.toThrow('cancelled concurrently');
      expect(notifications.emit).not.toHaveBeenCalled();
    });

    it('creates a paid row when the attempt has vanished', async () => {
      prisma.payment.updateMany.mockResolvedValue({ count: 0 });
      await expect(
        service.handlePaymobWebhook(SIGNATURE, callback(transaction())),
      ).resolves.toEqual({ handled: true, reason: 'PAID' });
      expect(prisma.payment.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          orderId: ORDER_ID,
          status: PaymentStatus.PAID,
          paymobTransactionId: String(TXN_ID),
        }),
      });
    });
  });

  describe('non-final and failed deliveries', () => {
    it('leaves every trace of a pending callback alone (rule b)', async () => {
      // `pending: true` is not a failure. Writing the transaction id here would
      // make the eventual success for the SAME transaction look like a duplicate
      // and lose the payment.
      await expect(
        service.handlePaymobWebhook(
          SIGNATURE,
          callback(transaction({ pending: true, success: false })),
        ),
      ).resolves.toEqual({ handled: false, reason: 'PENDING' });
      expect(prisma.payment.updateMany).not.toHaveBeenCalled();
      expect(prisma.payment.update).not.toHaveBeenCalled();
      expect(prisma.payment.create).not.toHaveBeenCalled();
      expect(prisma.order.updateMany).not.toHaveBeenCalled();
      expect(prisma.tx).not.toHaveBeenCalled();
      expect(audit.log).not.toHaveBeenCalled();
    });

    it('accepts a stringified "true" as pending', async () => {
      await expect(
        service.handlePaymobWebhook(
          SIGNATURE,
          callback(transaction({ pending: 'true', success: 'false' })),
        ),
      ).resolves.toEqual({ handled: false, reason: 'PENDING' });
    });

    it('fails the attempt on a decline without binding paymobTransactionId (QA-0054)', async () => {
      await expect(
        service.handlePaymobWebhook(
          SIGNATURE,
          callback(transaction({ success: false })),
        ),
      ).resolves.toEqual({ handled: true, reason: 'PAYMENT_FAILED' });
      expect(prisma.payment.updateMany).toHaveBeenCalledWith({
        where: { id: PAYMENT_ID, status: PaymentStatus.PENDING },
        data: {
          status: PaymentStatus.FAILED,
          failureReason: 'PROVIDER_REPORTED_FAILURE',
          rawWebhook: expect.any(Object),
        },
      });
      expect(lastPaymentUpdateMany()).not.toHaveProperty('paymobTransactionId');
      expect(prisma.order.updateMany).not.toHaveBeenCalled();
      expect(status.transition).not.toHaveBeenCalled();
    });

    it('reads an error flag as a failure even when success says otherwise', async () => {
      await expect(
        service.handlePaymobWebhook(
          SIGNATURE,
          callback(transaction({ error_occured: true })),
        ),
      ).resolves.toEqual({ handled: true, reason: 'PAYMENT_FAILED' });
    });

    it('accepts success after a prior decline for the same txn (QA-0054)', async () => {
      prisma.payment.findUnique.mockResolvedValue(
        paymentRow({ status: PaymentStatus.FAILED, failureReason: 'PROVIDER_REPORTED_FAILURE' }),
      );
      await expect(
        service.handlePaymobWebhook(SIGNATURE, callback(transaction())),
      ).resolves.toEqual({ handled: true, reason: 'PAID' });
      expect(status.transition).toHaveBeenCalled();
    });

    it('ignores a decline after success without undoing PAID (QA-0054)', async () => {
      prisma.payment.findUnique.mockResolvedValue(
        paymentRow({ status: PaymentStatus.PAID, paidAt: new Date() }),
      );
      prisma.order.findUnique.mockResolvedValue(
        payableOrder({
          paymentStatus: PaymentStatus.PAID,
          status: OrderStatus.PREPARING,
        }),
      );
      await expect(
        service.handlePaymobWebhook(
          SIGNATURE,
          callback(transaction({ success: false })),
        ),
      ).resolves.toEqual({ handled: true, reason: 'PAYMENT_FAILED' });
      // Decline only targets PENDING rows — paid attempt stays paid.
      expect(prisma.payment.updateMany).toHaveBeenCalledWith({
        where: { id: PAYMENT_ID, status: PaymentStatus.PENDING },
        data: expect.objectContaining({ status: PaymentStatus.FAILED }),
      });
      expect(status.transition).not.toHaveBeenCalled();
    });
  });

  describe('webhook fault injection (QA-0053)', () => {
    it('resumes PAID→PREPARING when duplicate arrives after PAID flip threw', async () => {
      const { Prisma } = await import('@prisma/client');
      prisma.webhookEvent.create.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('Unique', {
          code: 'P2002',
          clientVersion: 'test',
        }),
      );
      prisma.order.findUnique
        .mockResolvedValueOnce(payableOrder()) // resolveDelivery
        .mockResolvedValueOnce({
          status: OrderStatus.AWAITING_PAYMENT,
          paymentStatus: PaymentStatus.PAID,
          paymentMethod: PaymentMethod.ONLINE,
          orderNumber: 'EX-00001',
          userId: 'user-1',
          guestEmail: 'buyer@example.com',
          receiverPhone: '01012345678',
          totalCents: 25000,
        });
      await expect(
        service.handlePaymobWebhook(SIGNATURE, callback(transaction())),
      ).resolves.toEqual({ handled: true, reason: 'RESUMED' });
      expect(status.transition).toHaveBeenCalledWith(
        ORDER_ID,
        OrderStatus.PREPARING,
        { type: 'SYSTEM' },
        expect.objectContaining({ expectedFrom: OrderStatus.AWAITING_PAYMENT }),
      );
      expect(notifications.emit).toHaveBeenCalledWith(
        'ORDER_PAID',
        expect.objectContaining({ orderNumber: 'EX-00001' }),
      );
    });

    it('returns DUPLICATE without transition when already PREPARING', async () => {
      const { Prisma } = await import('@prisma/client');
      prisma.webhookEvent.create.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('Unique', {
          code: 'P2002',
          clientVersion: 'test',
        }),
      );
      prisma.order.findUnique
        .mockResolvedValueOnce(payableOrder({ status: OrderStatus.PREPARING, paymentStatus: PaymentStatus.PAID }))
        .mockResolvedValueOnce({
          status: OrderStatus.PREPARING,
          paymentStatus: PaymentStatus.PAID,
          paymentMethod: PaymentMethod.ONLINE,
          orderNumber: 'EX-00001',
          userId: 'user-1',
          guestEmail: null,
          receiverPhone: null,
          totalCents: 25000,
        });
      await expect(
        service.handlePaymobWebhook(SIGNATURE, callback(transaction())),
      ).resolves.toEqual({ handled: true, reason: 'DUPLICATE' });
      expect(status.transition).not.toHaveBeenCalled();
    });

    it('keeps pending out-of-order delivery from binding state before success', async () => {
      await expect(
        service.handlePaymobWebhook(
          SIGNATURE,
          callback(transaction({ pending: true, success: false })),
        ),
      ).resolves.toEqual({ handled: false, reason: 'PENDING' });
      expect(prisma.payment.updateMany).not.toHaveBeenCalled();
      await expect(
        service.handlePaymobWebhook(SIGNATURE, callback(transaction())),
      ).resolves.toEqual({ handled: true, reason: 'PAID' });
    });
  });

  describe('void and refund callbacks (rule c)', () => {
    it('never rewrites a confirmed payment', async () => {
      prisma.payment.findUnique.mockResolvedValue(
        paymentRow({ status: PaymentStatus.PAID, paidAt: new Date('2026-11-01') }),
      );
      await expect(
        service.handlePaymobWebhook(SIGNATURE, callback(transaction({ is_voided: true }))),
      ).resolves.toEqual({ handled: true, reason: 'REVERSED' });
      expect(prisma.payment.updateMany).not.toHaveBeenCalled();
      expect(prisma.payment.update).not.toHaveBeenCalled();
      expect(prisma.order.updateMany).not.toHaveBeenCalled();
      expect(status.transition).not.toHaveBeenCalled();
      expect(audit.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'PAYMENT_REVERSAL_NOTICE',
          after: expect.objectContaining({ kind: 'VOIDED' }),
        }),
      );
    });

    it('closes an open attempt as refunded', async () => {
      await expect(
        service.handlePaymobWebhook(SIGNATURE, callback(transaction({ is_refunded: true }))),
      ).resolves.toEqual({ handled: true, reason: 'REVERSED' });
      expect(lastPaymentUpdateMany()).toMatchObject({
        status: PaymentStatus.FAILED,
        failureReason: 'REFUNDED',
      });
      expect(audit.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'PAYMENT_REVERSAL_NOTICE' }),
      );
    });

    it('does not confirm money for a reversal that also claims success', async () => {
      await service.handlePaymobWebhook(
        SIGNATURE,
        callback(transaction({ is_voided: true, success: true })),
      );
      expect(prisma.order.updateMany).not.toHaveBeenCalled();
    });
  });

  describe('amount and currency re-checks (rule d)', () => {
    it('sends an amount mismatch to review without marking anything', async () => {
      await expect(
        service.handlePaymobWebhook(
          SIGNATURE,
          callback(transaction({ amount_cents: '1' })),
        ),
      ).resolves.toEqual({ handled: false, reason: 'AMOUNT_MISMATCH' });
      // Recorded, but the attempt is neither PAID nor FAILED: a human decides.
      expect(prisma.payment.update).toHaveBeenCalledWith({
        where: { id: PAYMENT_ID },
        data: expect.objectContaining({
          paymobTransactionId: String(TXN_ID),
          failureReason: expect.stringContaining('AMOUNT_MISMATCH'),
        }),
      });
      const data = (
        prisma.payment.update.mock.calls[0] as [{ data: Record<string, unknown> }]
      )[0].data;
      expect(data).not.toHaveProperty('status');
      expect(prisma.order.updateMany).not.toHaveBeenCalled();
      expect(status.transition).not.toHaveBeenCalled();
      expect(audit.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'PAYMENT_REVIEW_REQUIRED',
          after: expect.objectContaining({
            reason: 'AMOUNT_MISMATCH',
            reportedAmountCents: 1,
            expectedAmountCents: 25000,
          }),
        }),
      );
      expect(errorLog).toHaveBeenCalledWith(expect.stringContaining('PAYMENT REVIEW'));
    });

    it('also reviews an amount that disagrees with the attempt row', async () => {
      prisma.payment.findUnique.mockResolvedValue(paymentRow({ amountCents: 24000 }));
      await expect(
        service.handlePaymobWebhook(SIGNATURE, callback(transaction())),
      ).resolves.toEqual({ handled: false, reason: 'AMOUNT_MISMATCH' });
    });

    it('refuses a fractional amount instead of rounding it', async () => {
      await expect(
        service.handlePaymobWebhook(
          SIGNATURE,
          callback(transaction({ amount_cents: '25000.50' })),
        ),
      ).resolves.toEqual({ handled: false, reason: 'MALFORMED_AMOUNT' });
      expect(prisma.payment.update).not.toHaveBeenCalled();
      expect(prisma.payment.updateMany).not.toHaveBeenCalled();
    });

    it('accepts the currency code and Paymob’s numeric currency id alike', async () => {
      await expect(
        service.handlePaymobWebhook(SIGNATURE, callback(transaction({ currency: 'egp' }))),
      ).resolves.toEqual({ handled: true, reason: 'PAID' });
      await expect(
        service.handlePaymobWebhook(SIGNATURE, callback(transaction({ currency: 832 }))),
      ).resolves.toEqual({ handled: true, reason: 'PAID' });
      // An absent currency is not a statement about currency.
      await expect(
        service.handlePaymobWebhook(SIGNATURE, callback(transaction({ currency: '' }))),
      ).resolves.toEqual({ handled: true, reason: 'PAID' });
    });

    it('reviews a foreign currency', async () => {
      await expect(
        service.handlePaymobWebhook(SIGNATURE, callback(transaction({ currency: 'USD' }))),
      ).resolves.toEqual({ handled: false, reason: 'CURRENCY_MISMATCH' });
      expect(prisma.order.updateMany).not.toHaveBeenCalled();
      expect(audit.log).toHaveBeenCalledWith(
        expect.objectContaining({
          after: expect.objectContaining({ reason: 'CURRENCY_MISMATCH' }),
        }),
      );
    });
  });

  describe('stored payload', () => {
    it('strips credentials and card data at every depth', async () => {
      const obj = transaction({
        auth_token: 'gateway-token',
        payment_key: 'pk',
        payment_key_token: 'pkt',
        client_secret: 'egy_csk_test_1',
        hmac: SIGNATURE,
        payment_key_claims: {
          extra: { paymentId: PAYMENT_ID },
          payment_key_token: 'nested-pkt',
          auth_card_token: { pan: '4111111111111111', client_secret: 'cs' },
        },
      });
      prisma.order.updateMany.mockResolvedValue({ count: 1 });
      await service.handlePaymobWebhook(SIGNATURE, callback(obj));
      const stored = lastPaymentUpdateMany()['rawWebhook'] as Record<string, unknown>;
      const text = JSON.stringify(stored);
      expect(text).not.toContain('gateway-token');
      expect(text).not.toContain('nested-pkt');
      expect(text).not.toContain('4111111111111111');
      expect(text).not.toContain('egy_csk_test_1');
      expect(text).not.toContain(SIGNATURE);
      expect(text).not.toContain('5100XXXXXXXX3194');
      // Reconciliation fields survive the sweep.
      expect(stored).toMatchObject({ obj: { amount_cents: '25000', id: TXN_ID } });
      expect(
        (stored.obj as Record<string, unknown>).source_data as Record<string, unknown>,
      ).not.toHaveProperty('pan');
    });
  });

  describe('paymentStatus', () => {
    const attempts = [
      {
        id: PAYMENT_ID,
        provider: 'paymob',
        status: PaymentStatus.PENDING,
        amountCents: 25000,
        currency: 'EGP',
        providerRef: 'pi_test_1',
        paymobOrderId: '399862108',
        paymobTransactionId: null,
        failureReason: null,
        paidAt: null,
        createdAt: new Date('2026-11-01'),
      },
    ];

    function statusOrder(overrides: Record<string, unknown> = {}) {
      return {
        id: ORDER_ID,
        orderNumber: 'EX-00001',
        status: OrderStatus.AWAITING_PAYMENT,
        paymentStatus: PaymentStatus.PENDING,
        paymentMethod: PaymentMethod.ONLINE,
        totalCents: 25000,
        currency: 'EGP',
        expiresAt: null,
        userId: 'user-1',
        payments: attempts,
        ...overrides,
      };
    }

    it('returns the attempts and their provider references to the owner', async () => {
      prisma.order.findUnique.mockResolvedValue(statusOrder());
      const result = await service.paymentStatus(ORDER_ID, customer as never);
      expect(result).toMatchObject({
        orderNumber: 'EX-00001',
        paymentStatus: PaymentStatus.PENDING,
        payments: attempts,
      });
      // The owner id is not part of the public answer.
      expect(result).not.toHaveProperty('userId');
    });

    it('answers 404 for a foreign order and allows an admin', async () => {
      prisma.order.findUnique.mockResolvedValue(statusOrder({ userId: 'someone-else' }));
      const err = await expectError(service.paymentStatus(ORDER_ID, customer as never));
      expect(err.code).toBe(ErrorCodes.PAYMENT_ORDER_NOT_FOUND);
      expect(err.getStatus()).toBe(HttpStatus.NOT_FOUND);
      await expect(
        service.paymentStatus(ORDER_ID, admin as never),
      ).resolves.toMatchObject({ orderNumber: 'EX-00001' });
    });

    it('answers 404 for an unknown order', async () => {
      prisma.order.findUnique.mockResolvedValue(null);
      const err = await expectError(service.paymentStatus(ORDER_ID, customer as never));
      expect(err.getStatus()).toBe(HttpStatus.NOT_FOUND);
    });
  });

  describe('reconcileStaleOnlinePayments (QA-0009 / QA-0010 / QA-0029)', () => {
    const prevDry = process.env.RECONCILE_DRY_RUN;
    const prevAlias = process.env.PAYMOB_RECONCILE_DRY_RUN;
    const prevNode = process.env.NODE_ENV;

    const attempt = {
      id: PAYMENT_ID,
      providerRef: 'int_1',
      orderId: ORDER_ID,
      amountCents: 25000,
      currency: 'EGP',
    };

    afterEach(() => {
      if (prevDry === undefined) delete process.env.RECONCILE_DRY_RUN;
      else process.env.RECONCILE_DRY_RUN = prevDry;
      if (prevAlias === undefined) delete process.env.PAYMOB_RECONCILE_DRY_RUN;
      else process.env.PAYMOB_RECONCILE_DRY_RUN = prevAlias;
      if (prevNode === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevNode;
    });

    it('defaults to dry-run outside production and does not call HMAC or confirm', async () => {
      process.env.NODE_ENV = 'development';
      delete process.env.RECONCILE_DRY_RUN;
      delete process.env.PAYMOB_RECONCILE_DRY_RUN;
      prisma.payment.findMany.mockResolvedValue([attempt]);
      paymobClient.fetchIntention.mockResolvedValue({
        transactions: [transaction()],
      });

      const result = await service.reconcileStaleOnlinePayments();

      expect(result.wouldApply).toBe(1);
      expect(result.applied).toBe(0);
      expect(hmac.verify).not.toHaveBeenCalled();
      expect(prisma.tx).not.toHaveBeenCalled();
      expect(prisma.payment.findMany.mock.calls[0][0].take).toBe(30);
    });

    it('applies in production from the authenticated intention, not an unsigned callback', async () => {
      process.env.NODE_ENV = 'production';
      delete process.env.RECONCILE_DRY_RUN;
      delete process.env.PAYMOB_RECONCILE_DRY_RUN;
      prisma.payment.findMany.mockResolvedValue([attempt]);
      paymobClient.fetchIntention.mockResolvedValue({
        special_reference: PAYMENT_ID,
        transactions: [transaction()],
      });

      const result = await service.reconcileStaleOnlinePayments();

      expect(result.applied).toBe(1);
      expect(hmac.verify).not.toHaveBeenCalled();
      expect(status.transition).toHaveBeenCalled();
      expect(paymobClient.fetchIntention).toHaveBeenCalledWith('int_1');
    });

    it('tolerates a missing transactions[] when the intention is confirmed (QA-0010)', async () => {
      const { extractSettledTransaction } = await import('./payments.service.js');
      const settled = extractSettledTransaction({
        id: 'pi_live_9',
        confirmed: true,
        status: 'processed',
        special_reference: PAYMENT_ID,
        intention_detail: { amount: 25000, currency: 'EGP' },
        extras: { creation_extras: { paymentId: PAYMENT_ID, orderId: ORDER_ID } },
      });
      expect(settled).toBeTruthy();
      expect(settled?.id).toBeUndefined();
      expect(settled?.amount_cents).toBe(25000);
      expect(settled?.success).toBe(true);

      prisma.payment.findMany.mockResolvedValue([attempt]);
      paymobClient.fetchIntention.mockResolvedValue({
        id: 'pi_live_9',
        confirmed: true,
        status: 'processed',
        special_reference: PAYMENT_ID,
        intention_detail: { amount: 25000, currency: 'EGP' },
        extras: { creation_extras: { paymentId: PAYMENT_ID, orderId: ORDER_ID } },
      });

      const result = await service.reconcileStaleOnlinePayments({ dryRun: false });
      expect(result.applied).toBe(1);
      expect(hmac.verify).not.toHaveBeenCalled();
    });

    it('does not throw when transactions is null or the intention is still open', async () => {
      const { extractSettledTransaction } = await import('./payments.service.js');
      expect(extractSettledTransaction({ id: 'pi_1', transactions: null, status: 'intended' })).toBeNull();
      expect(extractSettledTransaction({ id: 'pi_2', status: 'intended', confirmed: false })).toBeNull();

      prisma.payment.findMany.mockResolvedValue([attempt]);
      paymobClient.fetchIntention.mockResolvedValue({ id: 'pi_2', status: 'intended', confirmed: false });

      const result = await service.reconcileStaleOnlinePayments({ dryRun: false });
      expect(result.applied).toBe(0);
      expect(result.skipped).toBe(1);
      expect(prisma.tx).not.toHaveBeenCalled();
    });

    it('refuses a settled intention bound to a different payment', async () => {
      prisma.payment.findMany.mockResolvedValue([attempt]);
      paymobClient.fetchIntention.mockResolvedValue({
        special_reference: '00000000-0000-4000-8000-000000000099',
        transactions: [transaction({ order: { id: 1, merchant_order_id: '00000000-0000-4000-8000-000000000099' } })],
      });

      const result = await service.reconcileStaleOnlinePayments({ dryRun: false });
      expect(result.applied).toBe(0);
      expect(result.skipped).toBe(1);
      expect(prisma.tx).not.toHaveBeenCalled();
    });

    it('refuses an amount that does not match the attempt', async () => {
      prisma.payment.findMany.mockResolvedValue([attempt]);
      paymobClient.fetchIntention.mockResolvedValue({
        transactions: [transaction({ amount_cents: '1' })],
      });

      const result = await service.reconcileStaleOnlinePayments({ dryRun: false });
      expect(result.applied).toBe(0);
      expect(result.skipped).toBe(1);
      expect(status.transition).not.toHaveBeenCalled();
    });

    it('stops issuing provider calls once the deadline passes (QA-0029)', async () => {
      prisma.payment.findMany.mockResolvedValue([attempt, { ...attempt, providerRef: 'int_2' }]);
      paymobClient.fetchIntention.mockResolvedValue({ transactions: [transaction()] });

      const result = await service.reconcileStaleOnlinePayments({ dryRun: true, deadlineMs: -1 });

      expect(paymobClient.fetchIntention).not.toHaveBeenCalled();
      expect(result.wouldApply).toBe(0);
      expect(result.scanned).toBe(2);
    });

    it('caps the batch even if a larger limit is requested', async () => {
      prisma.payment.findMany.mockResolvedValue([]);
      await service.reconcileStaleOnlinePayments({ limit: 1000 });
      expect(prisma.payment.findMany.mock.calls[0][0].take).toBe(50);
    });
  });
});

