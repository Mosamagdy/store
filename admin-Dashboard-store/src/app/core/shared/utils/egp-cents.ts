/**
 * EGP ↔ integer cents (piastres). Always round — never truncate float ×100.
 */

/** Convert EGP (may be fractional) to integer cents, half-up. */
export function egpToCents(egp: number): number {
  return Math.round(egp * 100);
}

/** Convert integer cents to EGP for display forms. */
export function centsToEgp(cents: number): number {
  return cents / 100;
}
