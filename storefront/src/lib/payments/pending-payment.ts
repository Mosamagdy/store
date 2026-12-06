/** Session-scoped proof for the Paymob return page (display-only polling). */

const STORAGE_KEY = 'exir_pending_payment';

export type PendingPayment = {
  orderId: string;
  orderNumber: string;
  /** Guest high-entropy access token — never logged; cleared after success. */
  accessToken: string | null;
};

export function rememberPendingPayment(pending: PendingPayment): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(pending));
  } catch {
    // private mode
  }
}

export function readPendingPayment(): PendingPayment | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PendingPayment;
    if (!parsed?.orderId || !parsed?.orderNumber) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearPendingPayment(): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}
