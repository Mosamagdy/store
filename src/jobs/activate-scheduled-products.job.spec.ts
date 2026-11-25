import { ProductStatus } from '@prisma/client';
import { ActivateScheduledProductsJob } from './activate-scheduled-products.job.js';

describe('ActivateScheduledProductsJob (QA-0036)', () => {
  it('publishes product.updated after claiming a due SCHEDULED row', async () => {
    const product = {
      id: 'p-sched',
      slug: 'due-product',
      nameEn: 'Due',
      basePriceCents: 1000,
      compareAtPriceCents: null,
      availableStock: 10,
      lowStockThreshold: 2,
    };
    const prisma = {
      product: {
        findMany: jest.fn().mockResolvedValue([product]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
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

    expect(events.publish).toHaveBeenCalledWith(
      'product.updated',
      expect.objectContaining({
        id: 'p-sched',
        slug: 'due-product',
        status: ProductStatus.LIVE,
      }),
    );
  });

  it('skips publish when the conditional update loses the race', async () => {
    const prisma = {
      product: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'p1',
            slug: 'x',
            nameEn: 'X',
            basePriceCents: 1,
            compareAtPriceCents: null,
            availableStock: 1,
            lowStockThreshold: 1,
          },
        ]),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
    };
    const events = { publish: jest.fn() };
    const cronLock = {
      runExclusive: jest.fn((_k: string, _t: number, fn: () => Promise<void>) => fn()),
    };
    const job = new ActivateScheduledProductsJob(
      prisma as never,
      cronLock as never,
      events as never,
    );
    await job.handle();
    expect(events.publish).not.toHaveBeenCalled();
  });
});
