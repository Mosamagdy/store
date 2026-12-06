import type { CartItem } from '@/types';
import type { BackendCartResponse } from '@/lib/api/cart-types';
import { resolveMediaUrl } from '@/lib/media-url';
import { mapCartLineProduct } from '@/lib/cart/map-cart-line-product';

export function mapBackendCartToItems(data: BackendCartResponse | null | undefined): CartItem[] {
  if (!data?.items?.length) return [];

  return data.items.map((line) => {
    const product =
      line.product && typeof line.product === 'object'
        ? mapCartLineProduct(line.product)
        : null;
  const variantId = `${line.productId}-v1`;
    const priceCents =
      typeof line.unitPriceCents === 'number'
        ? line.unitPriceCents
        : product
          ? Math.round(product.price * 100)
          : 0;

    return {
      id: line.id,
      productId: line.productId,
      variantId,
      name: product?.name ?? 'منتج',
      variantName: product?.volumeOrWeight ?? product?.variants?.[0]?.name ?? '',
      price: priceCents / 100,
      originalPrice: product?.originalPrice,
      image:
        product?.thumbnail ||
        resolveMediaUrl(
          typeof line.product?.thumbnail === 'string' ? line.product.thumbnail : undefined
        ),
      quantity: line.quantity,
      slug: product?.slug ?? line.productId,
    };
  });
}