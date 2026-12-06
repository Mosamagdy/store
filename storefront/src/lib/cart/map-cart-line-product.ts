import type { Product } from '@/types';
import { resolveMediaUrl } from '@/lib/media-url';

/** Cart-line product fields only — avoids pulling full zod schema into client bundles. */
export function mapCartLineProduct(raw: unknown): Product | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Record<string, unknown>;
  const id = typeof p.id === 'string' ? p.id : '';
  const slug = typeof p.slug === 'string' ? p.slug : id;
  const name = typeof p.name === 'string' ? p.name : 'منتج';
  if (!id) return null;

  const thumb =
    typeof p.thumbnail === 'string'
      ? p.thumbnail
      : typeof p.image === 'string'
        ? p.image
        : undefined;

  const priceCents = typeof p.priceCents === 'number' ? p.priceCents : null;
  const price =
    typeof p.price === 'number'
      ? p.price
      : priceCents != null
        ? priceCents / 100
        : 0;

  const shortDescription =
    typeof p.shortDescription === 'string' ? p.shortDescription : name;

  return {
    id,
    slug,
    name,
    subName: typeof p.subName === 'string' ? p.subName : undefined,
    shortDescription,
    description: typeof p.description === 'string' ? p.description : shortDescription,
    price,
    originalPrice: typeof p.originalPrice === 'number' ? p.originalPrice : undefined,
    thumbnail: resolveMediaUrl(thumb) || '',
    images: thumb ? [resolveMediaUrl(thumb)!] : [],
    category: 'bundles',
    categoryName: typeof p.categoryName === 'string' ? p.categoryName : '',
    inStock: p.inStock !== false,
    stockCount: typeof p.stockCount === 'number' ? p.stockCount : 0,
    rating: typeof p.rating === 'number' ? p.rating : 0,
    reviewCount: typeof p.reviewCount === 'number' ? p.reviewCount : 0,
    variants: [],
    ingredients: [],
    howToUse: [],
    benefits: [],
    volumeOrWeight: typeof p.volumeOrWeight === 'string' ? p.volumeOrWeight : undefined,
    isFeatured: Boolean(p.isFeatured),
  };
}