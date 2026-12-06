import { stockStatusFromAvailable } from '../realtime/stock-status.util.js';

/**
 * QA-0006: product.updated public payload shape (contract with admin SSE + storefront).
 */
describe('product.updated payload (QA-0006)', () => {
  it('exposes id/slug/price/status/stock fields the storefront can apply', () => {
    const product = {
      id: 'p1',
      slug: 'elixir-serum',
      basePriceCents: 19900,
      compareAtPriceCents: 24900,
      status: 'LIVE' as const,
      availableStock: 3,
      lowStockThreshold: 5,
    };
    const { stockStatus, stockLeft } = stockStatusFromAvailable(
      product.availableStock,
      product.lowStockThreshold,
    );
    const payload = {
      id: product.id,
      productId: product.id,
      slug: product.slug,
      basePriceCents: product.basePriceCents,
      compareAtPriceCents: product.compareAtPriceCents,
      status: product.status,
      stockStatus,
      stockLeft,
    };
    expect(payload).toEqual({
      id: 'p1',
      productId: 'p1',
      slug: 'elixir-serum',
      basePriceCents: 19900,
      compareAtPriceCents: 24900,
      status: 'LIVE',
      stockStatus: 'low_stock',
      stockLeft: 3,
    });
  });
});
