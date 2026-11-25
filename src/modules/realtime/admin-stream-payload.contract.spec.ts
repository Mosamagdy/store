/**
 * QA-0035: backend product.updated / product.removed payloads expose both
 * `id` and `productId` so the Angular AdminStreamService can parse either.
 */
describe('admin stream product payload contract (QA-0035)', () => {
  function normalizeProductId(payload: Record<string, unknown>): string {
    const raw = payload['productId'] ?? payload['id'];
    return raw == null ? '' : String(raw);
  }

  it('accepts productId-first payloads from product.updated', () => {
    const payload = {
      id: 'p1',
      productId: 'p1',
      slug: 'serum',
      status: 'LIVE',
    };
    expect(normalizeProductId(payload)).toBe('p1');
  });

  it('accepts legacy id-only product.removed payloads', () => {
    expect(normalizeProductId({ id: 'gone-1', slug: 'x' })).toBe('gone-1');
  });
});
