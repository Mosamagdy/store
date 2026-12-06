export const CACHE_TAGS = {
  catalog: 'catalog',
  categories: 'categories',
  products: 'products',
  product: (slug: string) => `product:${slug}`,
  productSlugs: 'product-slugs',
  settings: 'settings-public',
  shipping: 'shipping-zones',
  marketing: 'marketing',
  offers: 'offers',
  reviews: 'reviews',
} as const;