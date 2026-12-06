import { describe, expect, it } from 'vitest';
import { productIdFromPayload } from './admin-stream-payload';

/**
 * QA-0035: admin parser accepts both `productId` and `id` from backend events.
 */
describe('AdminStream product id contract', () => {
  it('reads productId when present', () => {
    expect(productIdFromPayload({ productId: 'abc', id: 'ignored' })).toBe('abc');
  });

  it('falls back to id', () => {
    expect(productIdFromPayload({ id: 'xyz' })).toBe('xyz');
  });

  it('returns empty when neither is set', () => {
    expect(productIdFromPayload({})).toBe('');
    expect(productIdFromPayload(undefined)).toBe('');
  });
});
