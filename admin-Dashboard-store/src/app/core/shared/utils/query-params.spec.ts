import { queryParams } from './query-params';

describe('queryParams', () => {
  it('sends the values that actually filter', () => {
    const params = queryParams({ page: 2, limit: 20, q: 'سيروم', sortBy: 'sku' });
    expect(params.get('page')).toBe('2');
    expect(params.get('limit')).toBe('20');
    expect(params.get('q')).toBe('سيروم');
    expect(params.get('sortBy')).toBe('sku');
  });

  it('drops the values that mean "no filter"', () => {
    const params = queryParams({ q: '', category: 'all', state: undefined, from: null });
    expect(params.keys()).toEqual([]);
  });

  it('keeps zero and false, because they are decisions', () => {
    const params = queryParams({ page: 0, active: false, stock: 0 });
    expect(params.get('page')).toBe('0');
    expect(params.get('active')).toBe('false');
    expect(params.get('stock')).toBe('0');
  });

  it('stringifies numbers the way the DTO expects', () => {
    const params = queryParams({ limit: 50 });
    expect(params.get('limit')).toBe('50');
  });

  it('escapes a term that contains a query separator', () => {
    const params = queryParams({ q: 'a&b=c' });
    // What the server must read back is the meaning, not one particular
    // escaping of it: `&` separates pairs, so it has to be percent-encoded or
    // the term would be cut in half.
    expect(params.toString()).toContain('%26');
    expect(new URLSearchParams(params.toString()).get('q')).toBe('a&b=c');
  });

  it('sends a Date as the ISO instant the DTO expects', () => {
    const params = queryParams({ from: new Date('2026-11-01T00:00:00.000Z') });
    expect(params.get('from')).toBe('2026-11-01T00:00:00.000Z');
  });
});
