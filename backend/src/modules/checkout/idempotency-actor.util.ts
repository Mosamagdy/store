import { timingSafeEqual } from 'node:crypto';
import { sha256Hex } from '../../common/utils/hash.util.js';

/**
 * Stable fingerprint for the buyer who first used an Idempotency-Key.
 * Authenticated → `user:<id>`; guest → `cart:<token>`. Never store raw tokens.
 */
export function computeIdempotencyActorHash(
  userId?: string | null,
  cartToken?: string | null,
): string | null {
  if (userId) return sha256Hex(`user:${userId}`);
  if (cartToken) return sha256Hex(`cart:${cartToken}`);
  return null;
}

/** Constant-time hex compare; false when either side is missing/mismatched length. */
export function actorHashesEqual(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b || a.length !== b.length) return false;
  try {
    return timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
  } catch {
    return false;
  }
}
