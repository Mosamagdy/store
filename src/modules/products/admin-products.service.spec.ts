import { ProductStatus } from '@prisma/client';
import { AdminProductsService } from './admin-products.service.js';
import { AppException } from '../../common/exceptions/app.exception.js';
import { ErrorCodes } from '../../common/exceptions/error-codes.js';

function makeProduct(overrides: Record<string, unknown> = {}) {
  return {
    id: 'p1',
    sku: 'SKU-1',
    slug: 'sku-1',
    status: ProductStatus.LIVE,
    reservedStock: 0,
    availableStock: 5,
    basePriceCents: 19900,
    compareAtPriceCents: null,
    lowStockThreshold: 5,
    images: [],
    deletedAt: null,
    ...overrides,
  };
}

describe('AdminProductsService.delete', () => {
  const audit = { log: jest.fn() };
  const images = {};
  const events = { publish: jest.fn() };

  function setup(opts: {
    product?: Record<string, unknown>;
    openOrder?: { id: string; orderId: string } | null;
    orderCount?: number;
    moveCount?: number;
  } = {}) {
    const product = makeProduct(opts.product);
    let offerWhere: unknown;
    const tx = {
      cartItem: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
      wishlistItem: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
      discountProduct: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
      review: {
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      productImage: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
      offerRule: {
        deleteMany: jest.fn().mockImplementation(async (args: { where: unknown }) => {
          offerWhere = args.where;
          return { count: 0 };
        }),
      },
      product: {
        update: jest.fn().mockResolvedValue(product),
        delete: jest.fn().mockResolvedValue(product),
      },
    };
    const prisma = {
      product: {
        findFirst: jest.fn().mockResolvedValue(product),
      },
      orderItem: {
        findFirst: jest.fn().mockResolvedValue(opts.openOrder ?? null),
        count: jest.fn().mockResolvedValue(opts.orderCount ?? 0),
      },
      stockMovement: {
        count: jest.fn().mockResolvedValue(opts.moveCount ?? 0),
      },
      $transaction: jest.fn(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
    };

    const stock = { adjust: jest.fn() };
    const service = new AdminProductsService(
      prisma as never,
      audit as never,
      images as never,
      events as never,
      stock as never,
    );
    return {
      service,
      tx,
      getOfferWhere: () => offerWhere,
    };
  }

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('soft-deletes and cleans offer rules via requiredProductId (not productId)', async () => {
    const { service, tx, getOfferWhere } = setup();
    const result = await service.delete('p1', 'admin-1');
    expect('softDeleted' in result && result.softDeleted).toBe(true);
    expect(tx.product.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: ProductStatus.ARCHIVED,
          publishedAt: null,
          scheduledAt: null,
        }),
      }),
    );
    expect(getOfferWhere()).toEqual({
      OR: [{ requiredProductId: 'p1' }, { giftProductId: 'p1' }],
    });
    expect(JSON.stringify(getOfferWhere())).not.toContain('"productId"');
    expect(tx.review.updateMany).toHaveBeenCalledWith({
      where: { productId: 'p1' },
      data: { isPublished: false },
    });
    expect(tx.productImage.deleteMany).toHaveBeenCalledWith({
      where: { productId: 'p1' },
    });
    expect(events.publish).toHaveBeenCalledWith(
      'product.removed',
      expect.objectContaining({ id: 'p1', productId: 'p1', slug: 'sku-1' }),
    );
  });

  it('blocks soft-delete when reservedStock > 0', async () => {
    const { service } = setup({ product: { reservedStock: 2 } });
    try {
      await service.delete('p1', 'admin-1');
      fail('expected AppException');
    } catch (err) {
      expect(err).toBeInstanceOf(AppException);
      expect((err as AppException).code).toBe(ErrorCodes.PRODUCT_HAS_RESERVED_STOCK);
    }
  });

  it('blocks soft-delete when product is on an open order', async () => {
    const { service } = setup({
      openOrder: { id: 'oi1', orderId: 'o1' },
    });
    try {
      await service.delete('p1', 'admin-1');
      fail('expected AppException');
    } catch (err) {
      expect((err as AppException).code).toBe(ErrorCodes.PRODUCT_HAS_OPEN_ORDERS);
    }
  });

  it('purge refuses non-DRAFT products', async () => {
    const { service } = setup({ product: { status: ProductStatus.LIVE } });
    await expect(service.delete('p1', 'admin-1', { purge: true })).rejects.toBeInstanceOf(
      AppException,
    );
  });

  it('purge refuses DRAFT with order or stock history', async () => {
    const { service } = setup({
      product: { status: ProductStatus.DRAFT },
      orderCount: 1,
      moveCount: 0,
    });
    try {
      await service.delete('p1', 'admin-1', { purge: true });
      fail('expected AppException');
    } catch (err) {
      expect((err as AppException).code).toBe(ErrorCodes.PRODUCT_PURGE_NOT_ALLOWED);
    }
  });

  it('purge hard-deletes a clean DRAFT', async () => {
    const { service, tx } = setup({
      product: { status: ProductStatus.DRAFT },
      orderCount: 0,
      moveCount: 0,
    });
    const result = await service.delete('p1', 'admin-1', { purge: true });
    expect('purged' in result && result.purged).toBe(true);
    expect(tx.product.delete).toHaveBeenCalledWith({ where: { id: 'p1' } });
  });
});
