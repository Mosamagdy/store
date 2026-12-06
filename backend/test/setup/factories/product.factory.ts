import { PrismaClient, ProductStatus, type Prisma, type Product } from '@prisma/client';

let sequence = 0;

function nextId(): number {
  sequence += 1;
  return sequence;
}

/**
 * Catalog fixtures are written directly (no category/product service round
 * trip): they describe a starting state, not a business operation.
 *
 * Stock is set consistently — `totalStock === availableStock + reservedStock` —
 * so the schema's CHECK constraints hold. Any *change* to these numbers in a
 * test must still go through the app, because only the ledger keeps the audit
 * trail.
 */
export async function createCategory(
  client: PrismaClient,
  overrides: Partial<Prisma.CategoryUncheckedCreateInput> = {},
): Promise<{ id: string }> {
  const id = nextId();
  return client.category.create({
    data: {
      slug: `fixture-category-${id}`,
      nameAr: `فئة ${id}`,
      nameEn: `Category ${id}`,
      sortOrder: id,
      isActive: true,
      ...overrides,
    },
  });
}

export interface ProductFixtureOptions extends Partial<Prisma.ProductUncheckedCreateInput> {
  categoryId?: string;
  /** Convenient knob: stock is written into all three counters consistently. */
  stock?: number;
}

export async function createProduct(
  client: PrismaClient,
  options: ProductFixtureOptions = {},
): Promise<Product> {
  const { stock = 10, categoryId, ...overrides } = options;
  const id = nextId();
  return client.product.create({
    data: {
      sku: `EXR-FIX-${id}`,
      slug: `fixture-product-${id}`,
      nameAr: `منتج ${id}`,
      nameEn: `Fixture Product ${id}`,
      basePriceCents: 10_000,
      currency: 'EGP',
      status: ProductStatus.LIVE,
      publishedAt: new Date(),
      totalStock: stock,
      availableStock: stock,
      reservedStock: 0,
      categoryId: categoryId ?? (await createCategory(client)).id,
      ...overrides,
    },
  });
}

/** Draft product: used to prove the public catalog never exposes unpublished rows. */
export async function createDraftProduct(
  client: PrismaClient,
  options: ProductFixtureOptions = {},
): Promise<Product> {
  return createProduct(client, {
    status: ProductStatus.DRAFT,
    publishedAt: null,
    ...options,
  });
}
