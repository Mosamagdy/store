import { CouponType } from '@prisma/client';
import { CouponsService } from './coupons.service.js';
import { CouponInvalidException } from '../../common/exceptions/coupon-invalid.exception.js';
import { ErrorCodes } from '../../common/exceptions/error-codes.js';

const NOW = new Date('2026-06-01T12:00:00.000Z');

function couponRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'coupon-1',
    code: 'SAVE10',
    type: CouponType.FIXED,
    value: 1_000,
    maxDiscountCents: null,
    startsAt: new Date('2026-01-01'),
    endsAt: null,
    isActive: true,
    usageLimit: null,
    perUserLimit: 1,
    minSubtotalCents: null,
    firstOrderOnly: false,
    categoryIds: null,
    productIds: null,
    ...overrides,
  };
}

function setup(options: {
  coupon?: Record<string, unknown> | null;
  redemptionCount?: number;
  perIdentityCount?: number;
} = {}) {
  const prisma = {
    coupon: {
      findUnique: jest.fn().mockResolvedValue(
        options.coupon === undefined ? couponRow() : options.coupon,
      ),
    },
    couponRedemption: {
      count: jest.fn().mockImplementation(({ where }: { where: Record<string, unknown> }) => {
        if (where.userId || where.OR || where.guestEmail || where.guestPhone) {
          return Promise.resolve(options.perIdentityCount ?? 0);
        }
        return Promise.resolve(options.redemptionCount ?? 0);
      }),
    },
  };
  const audit = { log: jest.fn() };
  const service = new CouponsService(prisma as never, audit as never);
  return { service, prisma };
}

const baseCtx = {
  eligibleSubtotalCents: 10_000,
  productIds: ['p1'],
  categoryIds: ['c1'],
  now: NOW,
};

describe('CouponsService.validate', () => {
  it('rejects firstOrderOnly when isFirstOrder is unknown (fail closed)', async () => {
    const { service } = setup({
      coupon: couponRow({ firstOrderOnly: true }),
    });

    await expect(
      service.validate('SAVE10', { ...baseCtx, userId: 'u1' }),
    ).rejects.toMatchObject({ code: ErrorCodes.COUPON_NOT_APPLICABLE });
    await expect(
      service.validate('SAVE10', { ...baseCtx, userId: 'u1' }),
    ).rejects.toBeInstanceOf(CouponInvalidException);
  });

  it('rejects firstOrderOnly when isFirstOrder is explicitly false', async () => {
    const { service } = setup({
      coupon: couponRow({ firstOrderOnly: true }),
    });

    await expect(
      service.validate('SAVE10', {
        ...baseCtx,
        userId: 'u1',
        isFirstOrder: false,
      }),
    ).rejects.toMatchObject({ code: ErrorCodes.COUPON_NOT_APPLICABLE });
  });

  it('allows firstOrderOnly when isFirstOrder is true', async () => {
    const { service } = setup({
      coupon: couponRow({ firstOrderOnly: true }),
    });

    const result = await service.validate('SAVE10', {
      ...baseCtx,
      userId: 'u1',
      isFirstOrder: true,
    });
    expect(result.discountCents).toBe(1_000);
  });

  it('enforces perUserLimit for guests via email/phone fingerprint', async () => {
    const { service, prisma } = setup({
      coupon: couponRow({ perUserLimit: 1 }),
      perIdentityCount: 1,
    });

    await expect(
      service.validate('SAVE10', {
        ...baseCtx,
        userId: null,
        guestEmail: 'guest@example.com',
        guestPhone: '+201012345678',
      }),
    ).rejects.toMatchObject({ code: ErrorCodes.COUPON_LIMIT_REACHED });

    expect(prisma.couponRedemption.count).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          couponId: 'coupon-1',
          released: false,
          OR: expect.arrayContaining([
            { guestEmail: 'guest@example.com' },
            { guestPhone: '+201012345678' },
          ]),
        }),
      }),
    );
  });

  it('rejects usageLimit when global redemptions are exhausted', async () => {
    const { service } = setup({
      coupon: couponRow({ usageLimit: 1 }),
      redemptionCount: 1,
    });

    await expect(service.validate('SAVE10', baseCtx)).rejects.toMatchObject({
      code: ErrorCodes.COUPON_LIMIT_REACHED,
    });
  });
});
