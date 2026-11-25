import type { ProductStatus } from '@prisma/client';
import { stockStatusFromAvailable } from '../realtime/stock-status.util.js';

/** Minimal public catalogue payload for `product.updated` (QA-0006 / QA-0027). */
export interface ProductUpdatedPayload {
  id: string;
  /** Alias for admin SSE parsers that historically read productId. */
  productId: string;
  slug: string;
  basePriceCents: number;
  compareAtPriceCents: number | null;
  status: ProductStatus;
  stockStatus: 'in_stock' | 'low_stock' | 'out_of_stock';
  stockLeft: number | null;
}

export function toProductUpdatedPayload(product: {
  id: string;
  slug: string;
  basePriceCents: number;
  compareAtPriceCents?: number | null;
  status: ProductStatus;
  availableStock: number;
  lowStockThreshold: number;
}): ProductUpdatedPayload {
  const { stockStatus, stockLeft } = stockStatusFromAvailable(
    product.availableStock,
    product.lowStockThreshold,
  );
  return {
    id: product.id,
    productId: product.id,
    slug: product.slug,
    basePriceCents: product.basePriceCents,
    compareAtPriceCents: product.compareAtPriceCents ?? null,
    status: product.status,
    stockStatus,
    stockLeft,
  };
}
