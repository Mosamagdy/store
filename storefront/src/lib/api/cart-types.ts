export interface BackendCartResponse {
  cartId: string;
  cartToken?: string;
  items: Array<{
    id: string;
    productId: string;
    quantity: number;
    savedForLater?: boolean;
    unitPriceCents?: number;
    product: Record<string, unknown>;
  }>;
  couponCode?: string | null;
  pricing: {
    subtotalCents: number;
    discountTotalCents: number;
    shippingCents: number;
    totalCents: number;
    currency: string;
  };
}