import { randomBytes } from 'node:crypto';

/** Crockford base32 alphabet (no I/L/O/U) — readable public suffixes. */
const SUFFIX_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/**
 * Public order number: EX-{seq}-{suffix}.
 * Sequence stays sequential for ops; the random suffix stops public enumeration (QA-0040).
 */
export function formatOrderNumber(sequence: number, suffix?: string): string {
  const seq = String(sequence).padStart(5, '0');
  const publicSuffix = (suffix ?? randomOrderSuffix(4)).toUpperCase();
  return `EX-${seq}-${publicSuffix}`;
}

/** 4-char high-entropy public suffix from crypto randomness. */
export function randomOrderSuffix(length = 4): string {
  const bytes = randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += SUFFIX_ALPHABET[bytes[i]! % SUFFIX_ALPHABET.length];
  }
  return out;
}

/**
 * Parse the numeric sequence part of an order number.
 * Accepts legacy `EX-00001` and public `EX-00001-A7K3`.
 */
export function parseOrderNumber(orderNumber: string): number {
  const m = /^EX-(\d+)(?:-[A-Z0-9]+)?$/i.exec(orderNumber.trim());
  return m ? parseInt(m[1]!, 10) : 0;
}

/** True if the string looks like a public or legacy order number. */
export function isOrderNumber(value: string): boolean {
  return /^EX-\d{5,}(?:-[A-Z0-9]{4,})?$/i.test(value.trim());
}
