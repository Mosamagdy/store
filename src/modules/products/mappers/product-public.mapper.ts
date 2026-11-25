import { Prisma } from '@prisma/client';
import type { Lang } from '../../../common/utils/i18n.util.js';
import type { ProductPriceView } from '../product-pricing.resolver.js';

/** Shape used by every public product read (no admin/inventory internals leak). */
export const PRODUCT_PUBLIC_INCLUDE = {
  category: { select: { slug: true, nameEn: true, nameAr: true } },
  images: { orderBy: { sortOrder: 'asc' }, select: { id: true, url: true, alt: true, sortOrder: true, isPrimary: true } },
} satisfies Prisma.ProductInclude;

export type ProductPublicRow = Prisma.ProductGetPayload<{ include: typeof PRODUCT_PUBLIC_INCLUDE }>;

export interface PublicProduct {
  id: string;
  sku: string;
  slug: string;
  name: string;
  description: string;
  category: { slug: string; name: string };
  brand: string | null;
  currency: string;
  basePriceCents: number;
  priceCents: number;
  compareAtPriceCents: number | null;
  onSale: boolean;
  discount: ProductPriceView['discount'];
  inStock: boolean;
  /** Largest quantity a buyer may take right now (stock ∩ per-order limit). */
  availableQuantity: number;
  isFeatured: boolean;
  isPromo: boolean;
  ratingAvg: number;
  ratingCount: number;
  images: ProductPublicRow['images'];
}

export interface PublicProductDetails extends PublicProduct {
  weightGrams: number | null;
  ageRange: string | null;
  ingredients: unknown;
  usageSteps: unknown;
  faqs: unknown;
  specs: unknown;
}

const pick = (row: ProductPublicRow, lang: Lang, base: 'name' | 'description'): string => {
  const ar = base === 'name' ? row.nameAr : row.descriptionAr;
  const en = base === 'name' ? row.nameEn : row.descriptionEn;
  return (lang === 'ar' ? (ar ?? en) : (en ?? ar)) ?? '';
};

/** Stock ∩ per-order cap — the "capped availableQuantity" of the public shape. */
function cappedQuantity(row: ProductPublicRow): number {
  if (row.availableStock <= 0) return 0;
  return row.perOrderLimit != null
    ? Math.min(row.availableStock, row.perOrderLimit)
    : row.availableStock;
}

export function toPublicProduct(
  row: ProductPublicRow,
  price: ProductPriceView | undefined,
  lang: Lang,
): PublicProduct {
  const view = price ?? {
    basePriceCents: row.basePriceCents,
    effectivePriceCents: row.basePriceCents,
    onSale: false,
    discount: null,
  };
  return {
    id: row.id,
    sku: row.sku,
    slug: row.slug,
    name: pick(row, lang, 'name'),
    description: pick(row, lang, 'description'),
    category: {
      slug: row.category.slug,
      name: lang === 'ar' ? (row.category.nameAr || row.category.nameEn) : row.category.nameEn,
    },
    brand: row.brand,
    currency: row.currency,
    basePriceCents: view.basePriceCents,
    priceCents: view.effectivePriceCents,
    compareAtPriceCents: row.compareAtPriceCents,
    onSale: view.onSale,
    discount: view.discount,
    inStock: row.availableStock > 0,
    availableQuantity: cappedQuantity(row),
    isFeatured: row.isFeatured,
    isPromo: row.isPromo,
    ratingAvg: row.ratingAvg,
    ratingCount: row.ratingCount,
    images: row.images,
  };
}

/** Detail view adds the long-form structured blocks. */
export function toPublicProductDetails(
  row: ProductPublicRow,
  price: ProductPriceView | undefined,
  lang: Lang,
): PublicProductDetails {
  return {
    ...toPublicProduct(row, price, lang),
    weightGrams: row.weightGrams,
    ageRange: row.ageRange,
    ingredients: row.ingredients,
    usageSteps: row.usageSteps,
    faqs: row.faqs,
    specs: row.specs,
  };
}
