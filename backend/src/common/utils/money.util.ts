/**
 * Money helpers — all amounts are integer piastres (minor units, EGP×100).
 * Never use floating point arithmetic for financial values.
 */

/** Round a float amount to integer minor units (half-up). */
export function toCents(amount: number): number {
  return Math.round(amount * 100);
}

/** Convert integer minor units to a display float. */
export function fromCents(cents: number): number {
  return cents / 100;
}

/**
 * Apply a percentage (e.g. 15 for 15%) to an integer cents amount,
 * rounding half-up to the nearest piastre.
 */
export function applyPercentCents(amountCents: number, percent: number): number {
  return Math.round(amountCents * (percent / 100));
}

/** Subtract a percentage discount from an amount; returns the discounted amount. */
export function percentDiscountCents(amountCents: number, percent: number): number {
  return amountCents - applyPercentCents(amountCents, percent);
}

/**
 * Extract VAT from a tax-inclusive amount.
 * ratePercent example: 14 → VAT portion of an amount that already includes VAT.
 */
export function extractVatFromInclusiveCents(
  inclusiveCents: number,
  ratePercent: number,
): number {
  return Math.round(inclusiveCents * (ratePercent / (100 + ratePercent)));
}

/** Sum cents safely (integers only). */
export function sumCents(values: readonly number[]): number {
  return values.reduce((acc, v) => acc + v, 0);
}

/** Clamp a computed discount so it never exceeds the base amount. */
export function clampDiscountCents(discountCents: number, baseCents: number): number {
  return Math.max(0, Math.min(discountCents, baseCents));
}
