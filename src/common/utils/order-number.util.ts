/** Order number generator: EX-00001 style, padded sequential. */
export function formatOrderNumber(sequence: number): string {
  return `EX-${String(sequence).padStart(5, '0')}`;
}

/**
 * Parse the numeric part of an order number. Returns 0 when the format
 * doesn't match (e.g. legacy rows).
 */
export function parseOrderNumber(orderNumber: string): number {
  const m = /^EX-(\d+)$/.exec(orderNumber);
  return m ? parseInt(m[1], 10) : 0;
}

/** True if the string looks like an order number (EX-xxxxx). */
export function isOrderNumber(value: string): boolean {
  return /^EX-\d{5,}$/.test(value);
}
