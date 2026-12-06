import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Generic HMAC-SHA512 helpers.
 *
 * What is signed — and in which order the values are concatenated — is a
 * gateway-specific protocol detail and lives with the gateway adapter, not
 * here. This file only knows how to compute and compare a signature.
 */
export function hmacSha512Hex(secret: string, payload: string): string {
  return createHmac('sha512', secret).update(payload).digest('hex');
}

/**
 * Constant-time comparison, hex-normalised.
 *
 * A missing, non-hex or wrong-length signature is reported as a mismatch here
 * rather than reaching `timingSafeEqual`, which throws on length differences —
 * an exception on the signature path would turn a rejected delivery into a 500.
 */
export function verifyHmacSha512(
  secret: string,
  payload: string,
  signatureHex: string,
): boolean {
  const expected = hmacSha512Hex(secret, payload);
  const provided = (signatureHex || '').toLowerCase();
  if (!/^[0-9a-f]*$/.test(provided)) return false;
  const a = Buffer.from(expected, 'hex');
  const b = Buffer.from(provided, 'hex');
  if (a.length !== b.length || a.length === 0) return false;
  return timingSafeEqual(a, b);
}
