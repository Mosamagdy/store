import { Prisma } from '@prisma/client';
import type { Lang } from '../../../common/utils/i18n.util.js';
import type { ProductPriceView } from '../product-pricing.resolver.js';

/** Shape used by every public product read (no admin/inventory internals leak). */
export const PRODUCT_PUBLIC_INCLUDE = {
  category: { select: { slug: true, nameEn: true, nameAr: true } },
  images: {
    orderBy: { sortOrder: 'asc' as const },
    select: {
      id: true,
      url: true,
      alt: true,
      sortOrder: true,
      isPrimary: true,
    },
  },
} satisfies Prisma.ProductInclude;

export type ProductPublicRow = Prisma.ProductGetPayload<{
  include: typeof PRODUCT_PUBLIC_INCLUDE;
}>;

export type PublicStockStatus = 'in_stock' | 'low_stock' | 'out_of_stock';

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
  stockStatus: PublicStockStatus;
  /** Exact remaining units only when at/below lowStockThreshold (and > 0). */
  stockLeft: number | null;
  /**
   * Purchase cap for the UI — not exact warehouse stock when comfortably in stock.
   * When low/out: capped by real available ∩ per-order limit.
   * When in_stock: perOrderLimit ?? 99 (hides exact high stock).
   */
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

const pick = (
  row: ProductPublicRow,
  lang: Lang,
  base: 'name' | 'description',
): string => {
  const ar = base === 'name' ? row.nameAr : row.descriptionAr;
  const en = base === 'name' ? row.nameEn : row.descriptionEn;
  return (lang === 'ar' ? (ar ?? en) : (en ?? ar)) ?? '';
};

function stockStatusOf(row: ProductPublicRow): PublicStockStatus {
  if (row.availableStock <= 0) return 'out_of_stock';
  if (row.availableStock <= row.lowStockThreshold) return 'low_stock';
  return 'in_stock';
}

/** Public purchase cap — never leaks exact high warehouse stock. */
function publicAvailableQuantity(row: ProductPublicRow): number {
  if (row.availableStock <= 0) return 0;
  const perOrder = row.perOrderLimit ?? 99;
  if (row.availableStock <= row.lowStockThreshold) {
    return Math.min(row.availableStock, perOrder);
  }
  return perOrder;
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
  const stockStatus = stockStatusOf(row);
  return {
    id: row.id,
    sku: row.sku,
    slug: row.slug,
    name: pick(row, lang, 'name'),
    description: pick(row, lang, 'description'),
    category: {
      slug: row.category.slug,
      name:
        lang === 'ar'
          ? row.category.nameAr || row.category.nameEn
          : row.category.nameEn,
    },
    brand: row.brand,
    currency: row.currency,
    basePriceCents: view.basePriceCents,
    priceCents: view.effectivePriceCents,
    compareAtPriceCents: row.compareAtPriceCents,
    onSale: view.onSale,
    discount: view.discount,
    inStock: row.availableStock > 0,
    stockStatus,
    stockLeft: stockStatus === 'low_stock' ? row.availableStock : null,
    availableQuantity: publicAvailableQuantity(row),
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
