import { createHash } from 'node:crypto';
import {
  actorHashesEqual,
  computeIdempotencyActorHash,
} from './idempotency-actor.util.js';

describe('idempotency-actor.util', () => {
  it('hashes authenticated callers as user:<id>', () => {
    const expected = createHash('sha256').update('user:abc').digest('hex');
    expect(computeIdempotencyActorHash('abc', 'ignored-cart')).toBe(expected);
  });

  it('hashes guests as cart:<token> when no user id', () => {
    const expected = createHash('sha256').update('cart:tok-1').digest('hex');
    expect(computeIdempotencyActorHash(null, 'tok-1')).toBe(expected);
  });

  it('returns null when neither identity is present', () => {
    expect(computeIdempotencyActorHash(undefined, undefined)).toBeNull();
  });

  it('compares actor hashes in constant time', () => {
    const a = computeIdempotencyActorHash('u1', null)!;
    expect(actorHashesEqual(a, a)).toBe(true);
    expect(actorHashesEqual(a, computeIdempotencyActorHash('u2', null))).toBe(false);
    expect(actorHashesEqual(a, null)).toBe(false);
  });
});
