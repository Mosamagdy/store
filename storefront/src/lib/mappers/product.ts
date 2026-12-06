import { z } from 'zod';
import type { Product } from '@/types';
import { LOCAL_IMAGES } from '@/lib/local-assets';
import { resolveMediaUrl } from '@/lib/media-url';

const backendProductSchema = z
  .object({
    id: z.string(),
    slug: z.string(),
    sku: z.string().optional(),
    name: z.string(),
    subName: z.string().optional(),
    brand: z.string().optional(),
    description: z.string().optional(),
    shortDescription: z.string().optional(),
    priceCents: z.number().optional(),
    price: z.number().optional(),
    compareAtPriceCents: z.number().optional(),
    basePriceCents: z.number().optional(),
    originalPrice: z.number().optional(),
    ratingAvg: z.number().optional(),
    rating: z.number().optional(),
    ratingCount: z.number().optional(),
    reviewCount: z.number().optional(),
    inStock: z.boolean().optional(),
    availableQuantity: z.number().optional(),
    stockCount: z.number().optional(),
    stockStatus: z.enum(['in_stock', 'low_stock', 'out_of_stock']).optional(),
    stockLeft: z.number().nullable().optional(),
    category: z
      .union([
        z.string(),
        z.object({ slug: z.string(), name: z.string().optional() }).passthrough(),
      ])
      .optional(),
    categoryName: z.string().optional(),
    images: z.array(z.union([z.string(), z.object({ url: z.string().optional(), isPrimary: z.boolean().optional() })])).optional(),
    thumbnail: z.string().optional(),
    image: z.string().optional(),
    ingredients: z.union([z.array(z.string()), z.string()]).optional(),
    usageSteps: z.union([z.array(z.string()), z.string()]).optional(),
    specs: z.union([z.array(z.string()), z.string()]).optional(),
    weightGrams: z.number().optional(),
    volumeOrWeight: z.string().optional(),
    onSale: z.boolean().optional(),
    isPromo: z.boolean().optional(),
    isFeatured: z.boolean().optional(),
    soldCount: z.number().optional(),
    salesCount: z.number().optional(),
    discount: z.object({ value: z.union([z.string(), z.number()]) }).optional(),
  })
  .passthrough();

export type BackendProductDto = z.infer<typeof backendProductSchema>;

export function parseBackendProduct(raw: unknown): BackendProductDto | null {
  const parsed = backendProductSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

function linesFromField(value: string[] | string | undefined, fallback: string[]): string[] {
  if (Array.isArray(value) && value.length > 0) return value.map(String);
  if (typeof value === 'string' && value.trim()) {
    return value.split('\n').filter(Boolean);
  }
  return fallback;
}

export function mapBackendProduct(raw: unknown): Product {
  const dto = parseBackendProduct(raw) ?? (raw as BackendProductDto);

  const price =
    typeof dto.priceCents === 'number'
      ? dto.priceCents / 100
      : typeof dto.price === 'number'
        ? dto.price
        : 0;

  const originalPrice =
    typeof dto.compareAtPriceCents === 'number' && dto.compareAtPriceCents > 0
      ? dto.compareAtPriceCents / 100
      : typeof dto.basePriceCents === 'number' &&
          typeof dto.priceCents === 'number' &&
          dto.basePriceCents > dto.priceCents
        ? dto.basePriceCents / 100
        : typeof dto.originalPrice === 'number'
          ? dto.originalPrice
          : undefined;

  const discountPercentage =
    originalPrice && originalPrice > price
      ? Math.round(((originalPrice - price) / originalPrice) * 100)
      : dto.discount?.value
        ? Number(dto.discount.value)
        : undefined;

  let images: string[] = [];
  if (Array.isArray(dto.images) && dto.images.length > 0) {
    images = dto.images
      .map((img) => (typeof img === 'string' ? img : img?.url))
      .filter(Boolean)
      .map((u) => resolveMediaUrl(u as string));
  }
  if (images.length === 0) {
    if (dto.thumbnail) images = [resolveMediaUrl(dto.thumbnail)];
    else if (dto.image) images = [resolveMediaUrl(dto.image)];
    else images = [LOCAL_IMAGES.serum, LOCAL_IMAGES.botanic, LOCAL_IMAGES.product];
  }

  const primaryRaw = Array.isArray(dto.images)
    ? dto.images.find((img) => typeof img === 'object' && img?.isPrimary)
    : null;
  const primaryUrl = primaryRaw
    ? resolveMediaUrl(typeof primaryRaw === 'string' ? primaryRaw : primaryRaw?.url)
    : null;
  const thumbnail =
    primaryUrl || images[0] || resolveMediaUrl(dto.thumbnail || dto.image) || LOCAL_IMAGES.serum;

  const rating =
    typeof dto.ratingAvg === 'number' && dto.ratingAvg > 0
      ? Number(dto.ratingAvg.toFixed(1))
      : typeof dto.rating === 'number'
        ? dto.rating
        : 0;

  const reviewCount =
    typeof dto.ratingCount === 'number' && dto.ratingCount > 0
      ? dto.ratingCount
      : typeof dto.reviewCount === 'number'
        ? dto.reviewCount
        : 0;

  const stockFromStatus =
    dto.stockStatus === 'out_of_stock'
      ? 0
      : typeof dto.stockLeft === 'number'
        ? dto.stockLeft
        : undefined;

  const stockCount =
    stockFromStatus ??
    (typeof dto.availableQuantity === 'number' ? dto.availableQuantity : (dto.stockCount ?? 0));

  const inStock =
    dto.stockStatus === 'out_of_stock'
      ? false
      : Boolean(dto.inStock ?? (stockCount > 0));

  const categorySlug =
    typeof dto.category === 'object' && dto.category && 'slug' in dto.category
      ? dto.category.slug
      : typeof dto.category === 'string'
        ? dto.category
        : 'slimming';
  const categoryName =
    typeof dto.category === 'object' && dto.category && 'name' in dto.category && dto.category.name
      ? dto.category.name
      : dto.categoryName || 'مستحضرات علاجية';

  const ingredients = linesFromField(dto.ingredients as string[] | string | undefined, []);
  const howToUse = linesFromField(dto.usageSteps as string[] | string | undefined, []);
  const benefits = linesFromField(dto.specs as string[] | string | undefined, []);

  const volumeOrWeight = dto.weightGrams
    ? `${dto.weightGrams} جرام`
    : dto.volumeOrWeight || 'الحجم القياسي';

  const variants = [
    {
      id: `${dto.id}-v1`,
      name: volumeOrWeight,
      sku: dto.sku || `${dto.slug}-STD`,
      price,
      originalPrice,
      inStock,
      stockCount,
    },
  ];

  const badge = dto.onSale
    ? 'خصم خاص 🔥'
    : dto.isPromo
      ? 'عرض مميز 🎁'
      : dto.isFeatured
        ? 'الأكثر طلباً ⭐'
        : undefined;

  const salesCount =
    typeof dto.salesCount === 'number'
      ? dto.salesCount
      : typeof dto.soldCount === 'number'
        ? dto.soldCount
        : undefined;

  return {
    id: dto.id,
    slug: dto.slug,
    sku: dto.sku,
    name: dto.name,
    subName: dto.brand ? `منتج أصلي من معمل ${dto.brand}` : dto.subName,
    description: dto.description || '',
    shortDescription:
      dto.shortDescription || (dto.description ? `${dto.description.slice(0, 110)}...` : ''),
    category: categorySlug,
    categoryName,
    price,
    originalPrice,
    discountPercentage,
    rating,
    reviewCount,
    salesCount,
    inStock,
    stockCount,
    isBestSeller: Boolean(dto.isPromo || dto.onSale || dto.isFeatured),
    isFeatured: Boolean(dto.isFeatured),
    isNatural: true,
    badge,
    images,
    thumbnail,
    variants,
    ingredients,
    howToUse,
    benefits,
    volumeOrWeight,
  };
}