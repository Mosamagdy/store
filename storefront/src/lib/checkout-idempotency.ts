/**
 * One Idempotency-Key per checkout attempt (QA-0051).
 * Persisted in sessionStorage until success or a definitive client failure so
 * retries / double-clicks reuse the same key and the backend can dedupe.
 */

const STORAGE_KEY = 'exir_checkout_idempotency_key';

function newKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `checkout-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
}

export function getOrCreateCheckoutIdempotencyKey(): string {
  if (typeof window === 'undefined') return newKey();
  try {
    const existing = sessionStorage.getItem(STORAGE_KEY);
    if (existing && existing.length >= 8) return existing;
    const key = newKey();
    sessionStorage.setItem(STORAGE_KEY, key);
    return key;
  } catch {
    return newKey();
  }
}

/** Clear after success or a non-retryable failure so the next attempt gets a fresh key. */
export function clearCheckoutIdempotencyKey(): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}

/** 5xx / network / 429 keep the key for safe retry; other errors mint a new attempt. */
export function shouldRetainCheckoutIdempotencyKey(status: number | undefined): boolean {
  if (status === undefined) return true; // network / unknown
  if (status === 429) return true;
  if (status >= 500) return true;
  return false;
}
