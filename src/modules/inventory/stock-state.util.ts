/** Derived stock health classification for a product. */
export type StockState = 'SAFE' | 'LOW' | 'CRITICAL' | 'DRAFT' | 'OUT';

export function computeStockState(
  status: string,
  availableStock: number,
  lowStockThreshold: number,
): StockState {
  if (status === 'DRAFT' || status === 'ARCHIVED') return 'DRAFT';
  if (availableStock <= 0) return 'OUT';
  if (availableStock <= Math.max(1, Math.floor(lowStockThreshold / 2))) return 'CRITICAL';
  if (availableStock <= lowStockThreshold) return 'LOW';
  return 'SAFE';
}
