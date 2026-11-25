import { HttpStatus, NotFoundException } from '@nestjs/common';
import {
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  Role,
} from '@prisma/client';
import { OrdersService } from './orders.service.js';
import { AppException } from '../../common/exceptions/app.exception.js';
import type { AuthenticatedUser } from '../../common/types/authenticated-user.type.js';

const ORDER_ID = '3f2504e0-4f89-11d3-9a0c-0305e82c1234';
const USER: AuthenticatedUser = {
  id: 'user-1',
  email: 'customer@example.test',
  role: Role.CUSTOMER,
  isGuest: false,
};

/** The row shape `toOrderView` reads, so the happy path can run to completion. */
function orderRow(overrides: Record<string, unknown> = {}) {
  return {
    id: ORDER_ID,
    orderNumber: 'EX-00001',
    status: OrderStatus.AWAITING_PAYMENT,
    paymentMethod: PaymentMethod.COD,
    paymentStatus: PaymentStatus.PENDING,
    currency: 'EGP',
    subtotalCents: 10000,
    discountTotalCents: 0,
    shippingCents: 5000,
    totalCents: 15000,
    couponCode: null,
    receiverName: 'Ola',
    receiverPhone: '01012345678',
    governorate: 'cairo',
    addressSnapshot: {
      governorate: 'cairo',
      city: 'Heliopolis',
      street: '12 Ibn Nabil St',
    },
    notes: null,
    shippingCarrier: null,
    shippingTrackingNumber: null,
    isGuest: false,
    expiresAt: null,
    createdAt: new Date('2026-10-31T10:00:00.000Z'),
    updatedAt: new Date('2026-10-31T10:00:00.000Z'),
    userId: USER.id,
    items: [
      {
        id: 'item-1',
        sku: 'EXR-1',
        nameEn: 'Toy',
        nameAr: 'لعبة',
        unitPriceCents: 10000,
        finalUnitPriceCents: 10000,
        lineDiscountCents: 0,
        quantity: 1,
        isGift: false,
        totalCents: 10000,
      },
    ],
    payments: [],
    ...overrides,
  };
}

function setup(row: Record<string, unknown> = orderRow()) {
  const prisma = {
    order: {
      findUnique: jest.fn().mockResolvedValue(row),
      findUniqueOrThrow: jest
        .fn()
        .mockResolvedValue({ addressSnapshot: row.addressSnapshot }),
      update: jest.fn().mockResolvedValue(orderRow({ ...row })),
      count: jest.fn().mockResolvedValue(1),
    },
  };
  const status = { transition: jest.fn() };
  const cart = { addItem: jest.fn() };
  const shipping = { assertUsable: jest.fn().mockResolvedValue(undefined) };
  const service = new OrdersService(
    prisma as never,
    status as never,
    cart as never,
    shipping as never,
  );
  return { service, prisma, status, cart, shipping };
}

describe('OrdersService address corrections', () => {
  it('refuses a governorate no active zone serves, before touching the order', async () => {
    const { service, prisma, shipping } = setup();
    shipping.assertUsable.mockRejectedValueOnce(
      new NotFoundException('Shipping zone not available for this governorate'),
    );

    await expect(
      service.updateMyAddress(
        ORDER_ID,
        { governorateCode: 'atlantis', city: 'Somewhere' },
        USER,
        'en',
      ),
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(shipping.assertUsable).toHaveBeenCalledWith('atlantis');
    expect(prisma.order.findUniqueOrThrow).not.toHaveBeenCalled();
    expect(prisma.order.update).not.toHaveBeenCalled();
  });

  it('applies the same gate to the admin correction route', async () => {
    const { service, prisma, shipping } = setup();
    shipping.assertUsable.mockRejectedValueOnce(new NotFoundException('nope'));

    await expect(
      service.updateAddressByAdmin(
        ORDER_ID,
        { governorateCode: 'nowhere' },
        'en',
      ),
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(shipping.assertUsable).toHaveBeenCalledWith('nowhere');
    expect(prisma.order.update).not.toHaveBeenCalled();
  });

  it('writes the denormalised governorate and the snapshot together when the zone exists', async () => {
    const { service, prisma, shipping } = setup();

    await service.updateMyAddress(
      ORDER_ID,
      { governorateCode: 'giza', city: 'Dokki' },
      USER,
      'en',
    );

    expect(shipping.assertUsable).toHaveBeenCalledWith('giza');
    const data = prisma.order.update.mock.calls[0][0].data;
    expect(data.governorate).toBe('giza');
    expect(data.addressSnapshot).toMatchObject({
      governorate: 'giza',
      city: 'Dokki',
    });
    // Untouched lines of the previous snapshot survive a partial patch.
    expect(data.addressSnapshot.street).toBe('12 Ibn Nabil St');
  });

  it('does not consult the zone table for a patch that changes no governorate', async () => {
    const { service, shipping } = setup();

    await service.updateMyAddress(ORDER_ID, { city: 'Nasr City' }, USER, 'en');

    expect(shipping.assertUsable).not.toHaveBeenCalled();
  });

  it('keeps the edit window in front of the zone gate', async () => {
    const { service, prisma, shipping } = setup(
      orderRow({ status: OrderStatus.SHIPPING }),
    );

    await expect(
      service.updateMyAddress(
        ORDER_ID,
        { governorateCode: 'atlantis' },
        USER,
        'en',
      ),
    ).rejects.toBeInstanceOf(AppException);

    expect(shipping.assertUsable).not.toHaveBeenCalled();
    expect(prisma.order.update).not.toHaveBeenCalled();
  });

  it('reports the frozen window as a conflict on the admin route too', async () => {
    const { service, shipping } = setup(
      orderRow({ status: OrderStatus.DELIVERED }),
    );

    await expect(
      service.updateAddressByAdmin(ORDER_ID, { city: 'Dokki' }, 'en'),
    ).rejects.toMatchObject({
      status: HttpStatus.CONFLICT,
    });
    expect(shipping.assertUsable).not.toHaveBeenCalled();
  });
});

describe('OrdersService ownership IDOR (QA-0065)', () => {
  it('returns 404 (not 403) for a foreign-owned order', async () => {
    const { service } = setup(orderRow({ userId: 'someone-else' }));
    await expect(service.getMine(ORDER_ID, USER, 'en')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(service.paymentStatus(ORDER_ID, USER)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('returns 404 for a missing order', async () => {
    const { service, prisma } = setup();
    prisma.order.findUnique.mockResolvedValue(null);
    await expect(service.getMine(ORDER_ID, USER, 'en')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
