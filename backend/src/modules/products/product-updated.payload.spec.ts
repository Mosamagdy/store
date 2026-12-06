import { ProductStatus } from '@prisma/client';
import { toProductUpdatedPayload } from './product-updated.payload.js';

describe('toProductUpdatedPayload (QA-0006)', () => {
  it('emits the minimal public catalogue fields including id+productId aliases', () => {
    expect(
      toProductUpdatedPayload({
        id: 'p1',
        slug: 'rose-oil',
        basePriceCents: 25000,
        compareAtPriceCents: 30000,
        status: ProductStatus.LIVE,
        availableStock: 3,
        lowStockThreshold: 5,
      }),
    ).toEqual({
      id: 'p1',
      productId: 'p1',
      slug: 'rose-oil',
      basePriceCents: 25000,
      compareAtPriceCents: 30000,
      status: ProductStatus.LIVE,
      stockStatus: 'low_stock',
      stockLeft: 3,
    });
  });

  it('maps out-of-stock and null compare-at', () => {
    expect(
      toProductUpdatedPayload({
        id: 'p2',
        slug: 'gone',
        basePriceCents: 100,
        status: ProductStatus.ARCHIVED,
        availableStock: 0,
        lowStockThreshold: 2,
      }),
    ).toMatchObject({
      compareAtPriceCents: null,
      stockStatus: 'out_of_stock',
      stockLeft: null,
    });
  });
});
