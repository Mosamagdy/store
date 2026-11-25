import { ProductStatus } from '@prisma/client';
import { ActivateScheduledProductsJob } from './activate-scheduled-products.job.js';

describe('ActivateScheduledProductsJob (QA-0036)', () => {
  it('publishes product.updated for each successfully claimed activation', async () => {
    const due = [
      {
        id: 'p1',
        slug: 'a',
        nameEn: 'A',
        basePriceCents: 100,
        compareAtPriceCents: null,
        availableStock: 4,
        lowStockThreshold: 5,
      },
      {
        id: 'p2',
        slug: 'b',
        nameEn: 'B',
        basePriceCents: 200,
        compareAtPriceCents: null,
        availableStock: 20,
        lowStockThreshold: 5,
      },
    ];
    const prisma = {
      product: {
        findMany: jest.fn().mockResolvedValue(due),
        updateMany: jest
          .fn()
          .mockResolvedValueOnce({ count: 1 })
          .mockResolvedValueOnce({ count: 0 }), // concurrent edit lost the race
      },
    };
    const events = { publish: jest.fn().mockResolvedValue(undefined) };
    const cronLock = {
      runExclusive: jest.fn((_k: string, _t: number, fn: () => Promise<void>) => fn()),
    };

    const job = new ActivateScheduledProductsJob(
      prisma as never,
      cronLock as never,
      events as never,
    );
    await job.handle();

    expect(events.publish).toHaveBeenCalledTimes(1);
    expect(events.publish).toHaveBeenCalledWith(
      'product.updated',
      expect.objectContaining({
        id: 'p1',
        slug: 'a',
        status: ProductStatus.LIVE,
        stockStatus: 'low_stock',
        stockLeft: 4,
      }),
    );
  });
});
