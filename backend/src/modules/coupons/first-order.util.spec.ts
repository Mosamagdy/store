import { OrderStatus } from '@prisma/client';
import { computeIsFirstOrder } from './first-order.util.js';

describe('computeIsFirstOrder', () => {
  it('returns undefined when no identity is available (fail-closed signal)', async () => {
    const client = { order: { count: jest.fn() } };
    await expect(computeIsFirstOrder(client as never, {})).resolves.toBeUndefined();
    expect(client.order.count).not.toHaveBeenCalled();
  });

  it('is true when the user has zero prior non-cancelled orders', async () => {
    const client = { order: { count: jest.fn().mockResolvedValue(0) } };
    await expect(
      computeIsFirstOrder(client as never, { userId: 'u1' }),
    ).resolves.toBe(true);
    expect(client.order.count).toHaveBeenCalledWith({
      where: {
        status: { not: OrderStatus.CANCELLED },
        OR: [{ userId: 'u1' }],
      },
    });
  });

  it('is false when a prior non-cancelled order exists for guest fingerprint', async () => {
    const client = { order: { count: jest.fn().mockResolvedValue(2) } };
    await expect(
      computeIsFirstOrder(client as never, {
        guestEmail: 'Guest@Example.com',
        guestPhone: '+201012345678',
      }),
    ).resolves.toBe(false);
    expect(client.order.count).toHaveBeenCalledWith({
      where: {
        status: { not: OrderStatus.CANCELLED },
        OR: [
          { guestEmail: 'guest@example.com' },
          { guestPhone: '+201012345678' },
          { receiverPhone: '+201012345678' },
        ],
      },
    });
  });
});
