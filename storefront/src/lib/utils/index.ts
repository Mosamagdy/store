import { STORE_CURRENCY } from '@/lib/local-assets';

export function formatPrice(amount: number, currency = STORE_CURRENCY): string {
  return `${amount.toLocaleString('ar-EG')} ${currency}`;
}

export function calculateDiscount(originalPrice?: number, currentPrice?: number): number {
  if (!originalPrice || !currentPrice || originalPrice <= currentPrice) return 0;
  return Math.round(((originalPrice - currentPrice) / originalPrice) * 100);
}

export function cn(...classes: (string | boolean | undefined | null)[]): string {
  return classes.filter(Boolean).join(' ');
}
