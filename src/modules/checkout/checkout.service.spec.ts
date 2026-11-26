import { HttpStatus } from '@nestjs/common';
import { PaymentMethod } from '@prisma/client';
import { CheckoutService } from './checkout.service.js';
import { AppException } from '../../common/exceptions/app.exception.js';
import { ErrorCodes } from '../../common/exceptions/error-codes.js';
import { InsufficientStockException } from '../../common/exceptions/insufficient-stock.exception.js';
import type { PlaceOrderDto } from './dto/place-order.dto.js';
import type { PricingResult } from '../pricing/pricing.types.js';
import type { AuthenticatedUser } from '../../common/types/authenticated-user.type.js';
import { Role } from '@prisma/client';

const ORDER_ID = '3f2504e0-4f89-11d3-9a0c-0305e82c1234';

const buyer: AuthenticatedUser = {
  id: 'user-1',
  email: 'buyer@example.com',
  role: Role.CUSTOMER,
  isGuest: false,
};

function orderRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: ORDER_ID,
    orderNumber: 'EX-00001',
    status: 'AWAITING_PAYMENT',
    paymentMethod: PaymentMethod.COD,
    paymentStatus: 'PENDING',
    currency: 'EGP',
    subtotalCents: 20_000,
    discountTotalCents: 0,
    shippingCents: 1_000,
    totalCents: 21_000,
    couponCode: null,
    receiverName: 'Buyer',
    receiverPhone: '+201000000000',
    governorate: 'cairo',
    addressSnapshot: { street: 'x' },
    notes: null,
    shippingCarrier: null,
    shippingTrackingNumber: null,
    isGuest: false,
    expiresAt: null,
    createdAt: new Date('2026-04-01T12:00:00.000Z'),
    updatedAt: new Date('2026-04-01T12:00:00.000Z'),
    userId: 'user-1',
    guestEmail: null,
    items: [],
    payments: [],
    ...overrides,
  };
}

function pricingResult(overrides: Partial<PricingResult> = {}): PricingResult {
  return {
    lines: [
      {
        productId: 'p1',
        nameEn: 'Toy',
        nameAr: 'لعبة',
        sku: 'EXR-1',
        quantity: 2,
        baseUnitPriceCents: 10_000,
        discountedUnitPriceCents: 10_000,
        productDiscountCents: 0,
        discountId: null,
        discountLabel: null,
        availableStock: 10,
        isLive: true,
      },
    ],
    gifts: [],
    appliedOffers: [],
    coupon: null,
    warnings: [],
    subtotalCents: 20_000,
    productDiscountCents: 0,
    offerDiscountCents: 0,
    couponDiscountCents: 0,
    discountTotalCents: 0,
    shippingCents: 1_000,
    totalCents: 21_000,
    currency: 'EGP',
    ...overrides,
  };
}

interface Options {
  pricing?: PricingResult;
  reserveError?: Error;
  existing?: Record<string, unknown> | null;
  guest?: boolean;
  paymentMethod?: PaymentMethod;
}

function setup(options: Options = {}) {
  const tx = {
    order: { update: jest.fn(), count: jest.fn().mockResolvedValue(0) },
    id: 'tx',
  };

  const prisma = {
    // Callback form of $transaction: run the closure with the fake tx client.
    $transaction: jest.fn(async (fn: (t: unknown) => Promise<unknown>) => fn(tx)),
    order: {
      findUnique: jest.fn(async ({ where }: { where: Record<string, unknown> }) =>
        where.idempotencyKey !== undefined
          ? (options.existing ?? null)
          : // The reloaded row mirrors the method that was actually placed.
            orderRow({ paymentMethod: options.paymentMethod ?? PaymentMethod.COD }),
      ),
      count: jest.fn().mockResolvedValue(0),
    },
    product: {
      findMany: jest.fn().mockResolvedValue([]),
    },
  };

  const pricing = { calculate: jest.fn().mockResolvedValue(options.pricing ?? pricingResult()) };
  const lines = {
    resolve: jest
      .fn()
      .mockResolvedValue({ lines: [{ productId: 'p1', quantity: 2 }], couponCode: null, cartId: 'cart-1' }),
  };
  const customers = {
    resolve: jest.fn().mockResolvedValue({
      governorate: 'cairo',
      userId: options.guest ? null : 'user-1',
      isGuest: options.guest ?? false,
      email: options.guest ? 'guest@example.com' : 'buyer@example.com',
      guestPhone: options.guest ? '+201000000000' : null,
      receiverPhone: '+201000000000',
    }),
  };
  const claimTokens = {
    issue: jest.fn().mockResolvedValue({ token: 'raw-claim-token', tokenId: 'tok-1' }),
  };
  const stock = {
    reserve: options.reserveError
      ? jest.fn().mockRejectedValue(options.reserveError)
      : jest.fn().mockResolvedValue(undefined),
  };
  const coupons = {
    lock: jest.fn().mockResolvedValue(undefined),
    redeem: jest.fn().mockResolvedValue(undefined),
  };
  const offerUsage = { consume: jest.fn().mockResolvedValue(undefined) };
  const cart = { clearCheckedOutLines: jest.fn().mockResolvedValue(undefined) };
  const settings = { number: jest.fn().mockResolvedValue(30) };
  const notifications = { emit: jest.fn().mockResolvedValue(undefined) };
  const audit = { log: jest.fn().mockResolvedValue(undefined) };
  const orderFactory = { create: jest.fn().mockResolvedValue({ id: ORDER_ID }) };
  const events = { publish: jest.fn().mockResolvedValue(undefined) };

  const service = new CheckoutService(
    prisma as never,
    pricing as never,
    lines as never,
    customers as never,
    claimTokens as never,
    stock as never,
    coupons as never,
    offerUsage as never,
    cart as never,
    settings as never,
    notifications as never,
    audit as never,
    orderFactory as never,
    events as never,
  );

  // Plain body first: the DTO class instance is only an interface for the
  // service, and tests need to extend it with hostile fields.
  const dtoBody = {
    paymentMethod: options.paymentMethod ?? PaymentMethod.COD,
    shippingAddress: { governorate: 'cairo' },
  };
  const dto = dtoBody as unknown as PlaceOrderDto;

  return {
    service,
    tx,
    prisma,
    pricing,
    lines,
    customers,
    claimTokens,
    stock,
    coupons,
    offerUsage,
    cart,
    settings,
    notifications,
    audit,
    orderFactory,
    dto,
    dtoBody,
  };
}

describe('CheckoutService.place', () => {
  it('runs pricing, order, stock, coupon and cart steps in ONE shared transaction', async () => {
    const h = setup();
    await h.service.place(h.dto, buyer, undefined, 'key-tx-1');

    expect(h.prisma.$transaction).toHaveBeenCalledTimes(1);
    // Prices are recomputed inside the transaction, on the same client.
    expect(h.pricing.calculate.mock.calls[0][2]).toBe(h.tx);
    expect(h.orderFactory.create.mock.calls[0][0].tx).toBe(h.tx);
    expect(h.stock.reserve.mock.calls[0][0]).toBe(h.tx);
    expect(h.cart.clearCheckedOutLines.mock.calls[0][0]).toBe(h.tx);
  });

  it('prices from server lines only — the client sends identifiers, never money', async () => {
    const h = setup();
    // A hostile body tries to smuggle cheap totals in.
    const hostile = {
      ...h.dtoBody,
      items: [{ productId: 'p1', quantity: 2, unitPriceCents: 1, totalCents: 2 }],
      totalCents: 2,
    } as unknown as PlaceOrderDto;
    await h.service.place(hostile, buyer, undefined, 'key-money-1');

    // The resolver's normalised lines (ids + quantities) are what pricing sees.
    expect(h.pricing.calculate.mock.calls[0][0]).toEqual([{ productId: 'p1', quantity: 2 }]);
    // And the persisted snapshot comes from the priced result, not the request.
    expect(h.orderFactory.create.mock.calls[0][0].pricing.totalCents).toBe(21_000);
  });

  it('reserves gift units together with the purchasable ones', async () => {
    const h = setup({
      pricing: pricingResult({
        gifts: [
          { productId: 'p1', nameEn: 'Gift', nameAr: 'هدية', quantity: 1, offerId: 'o1', offerName: 'Gift' },
        ],
      }),
    });
    await h.service.place(h.dto, buyer, undefined, 'key-gift-1');
    // Same product bought + gifted: one merged reservation of 3 units.
    expect(h.stock.reserve.mock.calls[0][1]).toEqual([
      { productId: 'p1', quantity: 3, name: 'Toy (EXR-1)' },
    ]);
  });

  it('leaves no post-commit effects when the stock reservation fails', async () => {
    const h = setup({ reserveError: new InsufficientStockException('Toy (EXR-1)', 2, 1) });
    await expect(h.service.place(h.dto, buyer, undefined, 'key-stock-1')).rejects.toBeInstanceOf(
      InsufficientStockException,
    );
    // Nothing outside the transaction runs, so Prisma's rollback is complete.
    expect(h.audit.log).not.toHaveBeenCalled();
    expect(h.notifications.emit).not.toHaveBeenCalled();
  });

  it('refuses to snapshot an order when a line is no longer purchasable', async () => {
    const dead = pricingResult({
      lines: [
        {
          productId: 'p1',
          nameEn: 'Toy',
          nameAr: 'لعبة',
          sku: 'EXR-1',
          quantity: 2,
          baseUnitPriceCents: 10_000,
          discountedUnitPriceCents: 10_000,
          productDiscountCents: 0,
          discountId: null,
          discountLabel: null,
          availableStock: 0,
          isLive: false,
        },
      ],
    });
    const h = setup({ pricing: dead });
    const error = await h.service
      .place(h.dto, buyer, undefined, 'key-dead-1')
      .catch((err: unknown) => err);
    expect(error).toBeInstanceOf(AppException);
    expect((error as AppException).code).toBe(ErrorCodes.CART_ITEM_UNAVAILABLE);
    expect((error as AppException).getStatus()).toBe(HttpStatus.CONFLICT);
    expect(h.orderFactory.create).not.toHaveBeenCalled();
    expect(h.stock.reserve).not.toHaveBeenCalled();
  });

  it('redeems the coupon once, with the server-computed amount', async () => {
    const h = setup({
      pricing: pricingResult({
        coupon: { code: 'WELCOME10', couponId: 'coupon-1', discountCents: 2_000, freeShipping: false },
        couponDiscountCents: 2_000,
        discountTotalCents: 2_000,
        totalCents: 19_000,
      }),
    });
    await h.service.place(h.dto, buyer, undefined, 'key-coupon-1');
    expect(h.coupons.redeem).toHaveBeenCalledTimes(1);
    expect(h.coupons.redeem.mock.calls[0][0]).toBe(h.tx);
    expect(h.coupons.redeem.mock.calls[0][1]).toEqual({
      couponId: 'coupon-1',
      orderId: ORDER_ID,
      userId: 'user-1',
      guestEmail: null,
      guestPhone: null,
      amountCents: 2_000,
    });
  });

  it('does not redeem anything when no coupon contributed to the price', async () => {
    const h = setup();
    await h.service.place(h.dto, buyer, undefined, 'key-nocoupon-1');
    expect(h.coupons.redeem).not.toHaveBeenCalled();
  });

  it('replays a repeated Idempotency-Key instead of placing a second order', async () => {
    const { createHash } = await import('node:crypto');
    const actorHash = createHash('sha256').update('user:user-1').digest('hex');
    const h = setup({
      existing: orderRow({ idempotencyKey: 'key-1', idempotencyActorHash: actorHash }),
    });
    const result = await h.service.place(h.dto, buyer, undefined, 'key-1');
    expect(result.replay).toBe(true);
    expect(h.prisma.$transaction).not.toHaveBeenCalled();
    expect(h.stock.reserve).not.toHaveBeenCalled();
  });

  it('refuses to reveal another buyer’s order through a reused key', async () => {
    const { createHash } = await import('node:crypto');
    const actorHash = createHash('sha256').update('user:someone-else').digest('hex');
    const h = setup({
      existing: orderRow({ userId: 'someone-else', idempotencyActorHash: actorHash }),
    });
    const error = await h.service.place(h.dto, buyer, undefined, 'key-1').catch((err: unknown) => err);
    expect(error).toBeInstanceOf(AppException);
    expect((error as AppException).code).toBe(ErrorCodes.IDEMPOTENCY_CONFLICT);
    expect(JSON.stringify(error)).not.toContain('EX-00001');
  });

  it('refuses guest Idempotency-Key replay when cart token does not match (QA-0042)', async () => {
    const { createHash } = await import('node:crypto');
    const victimHash = createHash('sha256').update('cart:victim-cart-token').digest('hex');
    const h = setup({
      guest: true,
      existing: orderRow({
        userId: null,
        isGuest: true,
        guestEmail: 'victim@example.com',
        idempotencyKey: 'guest-key-1',
        idempotencyActorHash: victimHash,
      }),
    });
    const error = await h.service
      .place(h.dto, undefined, 'attacker-cart-token', 'guest-key-1')
      .catch((err: unknown) => err);
    expect(error).toBeInstanceOf(AppException);
    expect((error as AppException).code).toBe(ErrorCodes.IDEMPOTENCY_CONFLICT);
    expect(JSON.stringify(error)).not.toContain('victim@example.com');
    expect(JSON.stringify(error)).not.toContain('EX-00001');
  });

  it('replays guest Idempotency-Key only when the same cart token is presented', async () => {
    const { createHash } = await import('node:crypto');
    const cartToken = 'same-guest-cart';
    const actorHash = createHash('sha256').update(`cart:${cartToken}`).digest('hex');
    const h = setup({
      guest: true,
      existing: orderRow({
        userId: null,
        isGuest: true,
        idempotencyKey: 'guest-key-ok',
        idempotencyActorHash: actorHash,
      }),
    });
    const result = await h.service.place(h.dto, undefined, cartToken, 'guest-key-ok');
    expect(result.replay).toBe(true);
    expect(h.prisma.$transaction).not.toHaveBeenCalled();
  });

  it('requires an Idempotency-Key on place-order (QA-0074)', async () => {
    const h = setup();
    const error = await h.service.place(h.dto, buyer).catch((err: unknown) => err);
    expect(error).toBeInstanceOf(AppException);
    expect((error as AppException).code).toBe(ErrorCodes.BAD_REQUEST);
    expect((error as AppException).getStatus()).toBe(HttpStatus.BAD_REQUEST);
    expect(h.prisma.$transaction).not.toHaveBeenCalled();
  });

  it('stores an actor hash on the order when placing (user identity)', async () => {
    const { createHash } = await import('node:crypto');
    const expected = createHash('sha256').update('user:user-1').digest('hex');
    const h = setup();
    await h.service.place(h.dto, buyer, undefined, 'key-place-1');
    expect(h.orderFactory.create.mock.calls[0][0].idempotencyActorHash).toBe(expected);
    expect(h.orderFactory.create.mock.calls[0][0].idempotencyKey).toBe('key-place-1');
  });

  it('stores a cart-token actor hash for guest place-order', async () => {
    const { createHash } = await import('node:crypto');
    const cartToken = 'guest-cart-abc';
    const expected = createHash('sha256').update(`cart:${cartToken}`).digest('hex');
    const h = setup({ guest: true });
    await h.service.place(h.dto, undefined, cartToken, 'key-guest-place');
    expect(h.orderFactory.create.mock.calls[0][0].idempotencyActorHash).toBe(expected);
  });

  it('hands the raw guest claim token back exactly once', async () => {
    const h = setup({ guest: true });
    const result = await h.service.place(h.dto, undefined, 'cart-token', 'key-claim-1');
    expect(h.claimTokens.issue.mock.calls[0][0]).toBe(h.tx);
    expect(result.claimToken).toBe('raw-claim-token');
    expect(h.tx.order.update).toHaveBeenCalledWith({
      where: { id: ORDER_ID },
      data: { claimTokenId: 'tok-1' },
    });
  });

  it('places an ONLINE order without contacting the payment gateway', async () => {
    // Starting an intention is a separate, explicit call now. The placed order
    // stands on its own, so a gateway outage can never show up as a failed
    // checkout, and no PENDING payment attempt is created behind the customer's
    // back.
    const h = setup({ paymentMethod: PaymentMethod.ONLINE });
    const result = await h.service.place(h.dto, buyer, undefined, 'key-online-1');
    expect(result.order).toBeDefined();
    expect(result).not.toHaveProperty('payment');
    expect(h.audit.log).toHaveBeenCalledTimes(1);
    expect(h.notifications.emit).toHaveBeenCalledTimes(1);
  });
});
