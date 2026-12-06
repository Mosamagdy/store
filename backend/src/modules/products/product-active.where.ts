import type { Prisma } from '@prisma/client';

/**
 * Soft-deleted products (`deletedAt != null`) must be invisible to catalogue,
 * cart, pricing, search, inventory lists and admin tables.
 *
 * SKU and slug of a soft-deleted product stay reserved: the unique indexes are
 * not dropped, so the same identifiers cannot be reused by a new product.
 */
export const ACTIVE_PRODUCT: Prisma.ProductWhereInput = { deletedAt: null };

/** Merge `deletedAt: null` into an existing where clause. */
export function whereActiveProduct(
  where: Prisma.ProductWhereInput = {},
): Prisma.ProductWhereInput {
  return { ...where, deletedAt: null };
}
