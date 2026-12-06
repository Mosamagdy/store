export type StockStatus = 'in_stock' | 'low_stock' | 'out_of_stock';

export function stockStatusFromAvailable(
  availableStock: number,
  lowStockThreshold: number,
): { stockStatus: StockStatus; stockLeft: number | null } {
  if (availableStock <= 0) return { stockStatus: 'out_of_stock', stockLeft: null };
  if (availableStock <= lowStockThreshold) {
    return { stockStatus: 'low_stock', stockLeft: availableStock };
  }
  return { stockStatus: 'in_stock', stockLeft: null };
}
