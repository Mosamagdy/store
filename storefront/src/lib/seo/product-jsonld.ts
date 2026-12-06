import { SITE_BRAND, siteUrl } from '@/lib/brand';
import { safeJsonLd } from '@/lib/safe-json-ld';
import type { Product } from '@/types';

export function buildProductJsonLd(product: Product, settingsName?: string) {
  const base = siteUrl();
  const availability = product.inStock
    ? 'https://schema.org/InStock'
    : 'https://schema.org/OutOfStock';

  const productNode: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.name,
    image: product.images,
    description: product.description || product.shortDescription,
    sku: product.variants[0]?.sku || product.sku || product.id,
    brand: {
      '@type': 'Brand',
      name: settingsName || SITE_BRAND.legalName,
    },
    offers: {
      '@type': 'Offer',
      url: `${base}/products/${product.slug}`,
      priceCurrency: 'EGP',
      price: product.price,
      itemCondition: 'https://schema.org/NewCondition',
      availability,
      seller: {
        '@type': 'Organization',
        name: settingsName || SITE_BRAND.legalName,
      },
    },
  };

  if (product.reviewCount > 0 && product.rating > 0) {
    productNode.aggregateRating = {
      '@type': 'AggregateRating',
      ratingValue: product.rating,
      reviewCount: product.reviewCount,
    };
  }

  const breadcrumb = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'الرئيسية', item: base },
      { '@type': 'ListItem', position: 2, name: 'المنتجات', item: `${base}/products` },
      {
        '@type': 'ListItem',
        position: 3,
        name: product.categoryName,
        item: `${base}/categories/${product.category}`,
      },
      {
        '@type': 'ListItem',
        position: 4,
        name: product.name,
        item: `${base}/products/${product.slug}`,
      },
    ],
  };

  return {
    productScript: safeJsonLd(productNode),
    breadcrumbScript: safeJsonLd(breadcrumb),
  };
}