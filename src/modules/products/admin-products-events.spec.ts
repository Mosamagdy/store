import { ProductStatus } from '@prisma/client';
import { AdminProductsService } from './admin-products.service.js';

/**
 * QA-0006 / QA-0027: admin catalogue writes must publish product.updated
 * (which bumps catalogVersion + revalidates via DomainEventsService).
 */
describe('AdminProductsService product.updated publishing', () => {
  const audit = { log: jest.fn() };
  const images = {
    reorder: jest.fn().mockResolvedValue([]),
    setPrimary: jest.fn().mockResolvedValue({ id: 'img1', isPrimary: true }),
    remove: jest.fn().mockResolvedValue({ id: 'img1', deleted: true }),
  };
  const events = { publish: jest.fn().mockResolvedValue(undefined) };
  const stock = { adjust: jest.fn() };

  const productRow = {
    id: 'p1',
    sku: 'SKU-1',
    slug: 'sku-1',
    status: ProductStatus.LIVE,
    basePriceCents: 19900,
    compareAtPriceCents: null,
    availableStock: 10,
    reservedStock: 0,
    lowStockThreshold: 5,
    images: [],
    deletedAt: null,
    category: null,
  };

  function service(prisma: Record<string, unknown>) {
    return new AdminProductsService(
      prisma as never,
      audit as never,
      images as never,
      events as never,
      stock as never,
    );
  }

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('publishes product.updated after setStatus', async () => {
    const prisma = {
      product: {
        findFirst: jest.fn().mockResolvedValue(productRow),
        update: jest.fn().mockResolvedValue(productRow),
      },
    };
    await service(prisma).setStatus('p1', ProductStatus.LIVE, 'admin-1');
    expect(events.publish).toHaveBeenCalledWith(
      'product.updated',
      expect.objectContaining({
        id: 'p1',
        productId: 'p1',
        slug: 'sku-1',
        basePriceCents: 19900,
        status: ProductStatus.LIVE,
        stockStatus: 'in_stock',
      }),
    );
  });

  it('publishes product.updated after setPromo', async () => {
    const prisma = {
      product: {
        findFirst: jest.fn().mockResolvedValue(productRow),
        update: jest.fn().mockResolvedValue({ ...productRow, isPromo: true }),
      },
    };
    await service(prisma).setPromo('p1', { isPromo: true }, 'admin-1');
    expect(events.publish).toHaveBeenCalledWith(
      'product.updated',
      expect.objectContaining({ id: 'p1', slug: 'sku-1' }),
    );
  });

  it('publishes product.updated for each row after bulk', async () => {
    const prisma = {
      product: {
        updateMany: jest.fn().mockResolvedValue({ count: 2 }),
        findMany: jest.fn().mockResolvedValue([
          productRow,
          { ...productRow, id: 'p2', slug: 'sku-2' },
        ]),
      },
    };
    await service(prisma).bulk(['p1', 'p2'], 'live', 'admin-1');
    expect(events.publish).toHaveBeenCalledTimes(2);
    expect(events.publish).toHaveBeenCalledWith(
      'product.updated',
      expect.objectContaining({ id: 'p2', slug: 'sku-2' }),
    );
  });

  it('publishes product.updated after image reorder', async () => {
    const prisma = {
      product: {
        findFirst: jest.fn().mockResolvedValue(productRow),
      },
    };
    await service(prisma).reorderImages('p1', ['img1']);
    expect(images.reorder).toHaveBeenCalledWith('p1', ['img1']);
    expect(events.publish).toHaveBeenCalledWith(
      'product.updated',
      expect.objectContaining({ id: 'p1' }),
    );
  });
});
