import { CouponRedemptionService } from './coupon-redemption.service.js';
import { CouponInvalidException } from '../../common/exceptions/coupon-invalid.exception.js';
import { ErrorCodes } from '../../common/exceptions/error-codes.js';

interface Options {
  usageLimit?: number | null;
  perUserLimit?: number | null;
  globalUsed?: number;
  identityUsed?: number;
}

function setup(options: Options = {}) {
  const queries: string[] = [];
  const tx = {
    $queryRaw: jest.fn(async (strings: TemplateStringsArray, ..._values: unknown[]) => {
      queries.push(strings.join('?'));
      return [
        {
          id: 'coupon-1',
          usageLimit: options.usageLimit === undefined ? 1 : options.usageLimit,
          perUserLimit: options.perUserLimit === undefined ? 1 : options.perUserLimit,
        },
      ];
    }),
    couponRedemption: {
      count: jest.fn().mockImplementation(({ where }: { where: Record<string, unknown> }) => {
        if (where.userId || where.OR) {
          return Promise.resolve(options.identityUsed ?? 0);
        }
        return Promise.resolve(options.globalUsed ?? 0);
      }),
      create: jest.fn().mockResolvedValue({ id: 'red-1' }),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      findUnique: jest.fn(),
    },
  };
  const service = new CouponRedemptionService();
  return { service, tx, queries };
}

describe('CouponRedemptionService.redeem (atomic)', () => {
  it('exposes lock() for early FOR UPDATE before stock (R3-0003)', async () => {
    const { service, tx, queries } = setup();
    await service.lock(tx as never, 'coupon-1');
    expect(queries[0]).toContain('FOR UPDATE');
    expect(tx.couponRedemption.create).not.toHaveBeenCalled();
  });

  it('locks the coupon row FOR UPDATE before counting and inserting', async () => {
    const { service, tx, queries } = setup({ usageLimit: 1, globalUsed: 0 });

    await service.redeem(tx as never, {
      couponId: 'coupon-1',
      orderId: 'order-1',
      userId: 'user-1',
      amountCents: 500,
    });

    expect(tx.$queryRaw).toHaveBeenCalled();
    expect(queries[0]).toContain('FOR UPDATE');
    expect(tx.couponRedemption.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        couponId: 'coupon-1',
        orderId: 'order-1',
        userId: 'user-1',
        amountCents: 500,
        released: false,
      }),
    });
  });

  it('rejects when usageLimit is already reached under the lock', async () => {
    const { service, tx } = setup({ usageLimit: 1, globalUsed: 1 });

    await expect(
      service.redeem(tx as never, {
        couponId: 'coupon-1',
        orderId: 'order-2',
        userId: 'user-2',
        amountCents: 500,
      }),
    ).rejects.toBeInstanceOf(CouponInvalidException);

    await expect(
      service.redeem(tx as never, {
        couponId: 'coupon-1',
        orderId: 'order-2',
        userId: 'user-2',
        amountCents: 500,
      }),
    ).rejects.toMatchObject({ code: ErrorCodes.COUPON_LIMIT_REACHED });

    expect(tx.couponRedemption.create).not.toHaveBeenCalled();
  });

  it('stores guest fingerprint on the redemption row', async () => {
    const { service, tx } = setup({ usageLimit: null, perUserLimit: 1, identityUsed: 0 });

    await service.redeem(tx as never, {
      couponId: 'coupon-1',
      orderId: 'order-3',
      userId: null,
      guestEmail: 'guest@example.com',
      guestPhone: '+201012345678',
      amountCents: 200,
    });

    expect(tx.couponRedemption.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: null,
        guestEmail: 'guest@example.com',
        guestPhone: '+201012345678',
      }),
    });
  });

  it('rejects guest redeem when perUserLimit is exhausted for the fingerprint', async () => {
    const { service, tx } = setup({ usageLimit: null, perUserLimit: 1, identityUsed: 1 });

    await expect(
      service.redeem(tx as never, {
        couponId: 'coupon-1',
        orderId: 'order-4',
        userId: null,
        guestEmail: 'guest@example.com',
        guestPhone: '+201012345678',
        amountCents: 200,
      }),
    ).rejects.toMatchObject({ code: ErrorCodes.COUPON_LIMIT_REACHED });
  });
});
