/**
 * RT contract: public catalogue SSE wire format must match storefront parser.
 * Backend writes `event: <type>` + `data: <bare payload JSON>`.
 * Storefront parseCatalogSseData (mirrored here) accepts bare payload or wrapped.
 */
describe('catalog SSE wire contract (RT)', () => {
  function parseCatalogSseData(
    eventName: string,
    rawData: string,
  ): { type: string; payload: Record<string, unknown> } | null {
    try {
      const parsed = JSON.parse(rawData) as Record<string, unknown>;
      if (
        parsed &&
        typeof parsed === 'object' &&
        typeof parsed.type === 'string' &&
        parsed.payload &&
        typeof parsed.payload === 'object'
      ) {
        return {
          type: parsed.type,
          payload: parsed.payload as Record<string, unknown>,
        };
      }
      const type = eventName && eventName !== 'message' ? eventName : String(parsed.type ?? '');
      if (!type) return null;
      return { type, payload: parsed };
    } catch {
      return null;
    }
  }

  const livePayload = {
    id: 'p1',
    productId: 'p1',
    slug: 'serum',
    basePriceCents: 9900,
    compareAtPriceCents: null,
    status: 'LIVE',
    stockStatus: 'in_stock',
    stockLeft: 12,
  };

  it('parses named product.updated with bare payload (backend wire format)', () => {
    const parsed = parseCatalogSseData('product.updated', JSON.stringify(livePayload));
    expect(parsed?.type).toBe('product.updated');
    expect(parsed?.payload.id).toBe('p1');
    expect(parsed?.payload.basePriceCents).toBe(9900);
    expect(parsed?.payload.status).toBe('LIVE');
  });

  it('parses catalog.version bare payload', () => {
    const parsed = parseCatalogSseData('catalog.version', JSON.stringify({ version: 42 }));
    expect(parsed?.type).toBe('catalog.version');
    expect(parsed?.payload.version).toBe(42);
  });

  it('parses product.removed bare payload', () => {
    const parsed = parseCatalogSseData(
      'product.removed',
      JSON.stringify({ id: 'gone', productId: 'gone', slug: 'x' }),
    );
    expect(parsed?.type).toBe('product.removed');
    expect(parsed?.payload.id).toBe('gone');
  });

  it('still accepts wrapped { type, payload }', () => {
    const parsed = parseCatalogSseData(
      'message',
      JSON.stringify({ type: 'stock.changed', payload: { id: 'p2', stockLeft: 0 } }),
    );
    expect(parsed?.type).toBe('stock.changed');
    expect(parsed?.payload.stockLeft).toBe(0);
  });

  it('rejects the broken storefront assumption that bare payload has .payload', () => {
    const bare = JSON.parse(JSON.stringify(livePayload)) as Record<string, unknown>;
    // Old buggy client: const payload = data.payload ?? {}
    const buggy = (bare.payload as Record<string, unknown> | undefined) ?? {};
    expect(Object.keys(buggy)).toHaveLength(0);
    // Fixed client reads bare as payload:
    const fixed = parseCatalogSseData('product.updated', JSON.stringify(livePayload));
    expect(fixed?.payload.id).toBe('p1');
  });
});
