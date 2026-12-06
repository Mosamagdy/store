import type { SeedClient } from './seed-utils.js';
import { createIfMissing, seedLog } from './seed-utils.js';

const PRODUCTS: Array<{
  sku: string;
  slug: string;
  nameAr: string;
  nameEn: string;
  descriptionAr: string;
  descriptionEn: string;
  categorySlug: string;
  basePriceCents: number;
  compareAtPriceCents: number | null;
  totalStock: number;
  isFeatured: boolean;
  isPromo: boolean;
  images: Array<{ url: string; alt: string; sortOrder: number; isPrimary: boolean }>;
}> = [
  {
    sku: 'EXR-SLM-001',
    slug: 'thermo-slimming-serum',
    nameAr: 'سيروم حرق الدهون ونحت القوام الحراري',
    nameEn: 'Thermo Active Slimming & Sculpting Serum',
    descriptionAr: 'سيروم طبيعي متطور صُمم خصيصاً لاستهداف الدهون العنيدة في مناطق البطن، الأرداف، والذراعين.',
    descriptionEn: 'Advanced natural serum targeting stubborn fat in abdominal and hip areas.',
    categorySlug: 'slimming',
    basePriceCents: 34900,
    compareAtPriceCents: 48000,
    totalStock: 85,
    isFeatured: true,
    isPromo: true,
    images: [
      { url: '/luxury_minimalist_amber_and_frosted_glass_pump_bottle_cosmetic_skincare_facial.webp', alt: 'سيروم حرق الدهون ونحت القوام', sortOrder: 0, isPrimary: true },
      { url: '/luxury_beauty_and_wellness_botanic.webp', alt: 'مستخلصات نباتية طبيعية', sortOrder: 1, isPrimary: false },
    ],
  },
  {
    sku: 'EXR-SLM-002',
    slug: 'contour-slimming-cream',
    nameAr: 'كريم التخسيس المركز ونحت البطن والأرداف',
    nameEn: 'Concentrated Body Contouring & Cellulite Cream',
    descriptionAr: 'تركيبة غنية بالخلاصات النباتية الحارقة للدهون ومضادات السيلوليت لشد الترهلات.',
    descriptionEn: 'Rich herbal contouring cream for cellulite reduction and skin firming.',
    categorySlug: 'slimming',
    basePriceCents: 39900,
    compareAtPriceCents: 55000,
    totalStock: 60,
    isFeatured: true,
    isPromo: false,
    images: [
      { url: '/premium_sleek_matte_minimalist_jar_of_nutritional_wellness_dietary_carbohydrate.webp', alt: 'كريم التخسيس المركز', sortOrder: 0, isPrimary: true },
    ],
  },
  {
    sku: 'EXR-SKN-003',
    slug: 'vitamin-c-hyaluronic-serum',
    nameAr: 'سيروم النضارة الفائق بفيتامين C وحمض الهيالورونيك',
    nameEn: 'Ultra Glow Vitamin C & Hyaluronic Acid Serum',
    descriptionAr: 'تركيبة صيدلانية نقية مضادة للأكسدة تعمل على توحيد لون البشرة وإزالة التصبغات.',
    descriptionEn: 'Pure pharmaceutical antioxidant formula that evens skin tone.',
    categorySlug: 'skincare',
    basePriceCents: 44900,
    compareAtPriceCents: 60000,
    totalStock: 90,
    isFeatured: true,
    isPromo: true,
    images: [
      { url: '/luxury_beauty_and_wellness_botanic.webp', alt: 'سيروم النضارة الفائق', sortOrder: 0, isPrimary: true },
    ],
  },
  {
    sku: 'EXR-HAR-004',
    slug: 'royal-hair-growth-oil',
    nameAr: 'زيت إكسير الملكي لإنبات وتكثيف بصيلات الشعر',
    nameEn: 'Royal Hair Growth & Follicle Boosting Elixir Oil',
    descriptionAr: 'مزيج استثنائي من 7 زيوت صيدلانية معصورة على البارد مع الروزماري وإكليل الجبل المركز.',
    descriptionEn: 'Exceptional blend of 7 cold-pressed oils with concentrated rosemary.',
    categorySlug: 'haircare',
    basePriceCents: 38000,
    compareAtPriceCents: 50000,
    totalStock: 75,
    isFeatured: false,
    isPromo: false,
    images: [
      { url: '/png.webp', alt: 'زيت إكسير الملكي للشعر', sortOrder: 0, isPrimary: true },
    ],
  },
  {
    sku: 'EXR-BND-005',
    slug: 'complete-glow-slimming-bundle',
    nameAr: 'باقة إكسير الذهبية المتكاملة (نضارة + قوام مثالي)',
    nameEn: 'Elixir Ultimate Glow & Contouring Full Bundle',
    descriptionAr: 'المجموعة الشاملة الأكثر مبيعاً: تشمل سيروم التخسيس الحراري + كريم النحت المركز + سيروم النضارة.',
    descriptionEn: 'The ultimate bestselling bundle: Thermo Slimming Serum + Contouring Cream + Glow Vitamin C Serum.',
    categorySlug: 'bundles',
    basePriceCents: 89900,
    compareAtPriceCents: 135000,
    totalStock: 40,
    isFeatured: true,
    isPromo: true,
    images: [
      { url: '/luxury_minimalist_amber_and_frosted_glass_pump_bottle_cosmetic_skincare_facial.webp', alt: 'باقة إكسير الذهبية المتكاملة', sortOrder: 0, isPrimary: true },
    ],
  },
];

/** Returns a map of SKU → product id for the given SKU list. */
export async function productIdsBySku(
  client: SeedClient,
  skus: string[],
): Promise<Map<string, string>> {
  const rows = await client.product.findMany({
    where: { sku: { in: skus } },
    select: { id: true, sku: true },
  });
  return new Map(rows.map((r) => [r.sku, r.id]));
}

export async function seedProducts(client: SeedClient): Promise<void> {
  let created = 0;
  for (const product of PRODUCTS) {
    const category = await client.category.findUnique({ where: { slug: product.categorySlug } });
    if (!category) continue;

    const { images, categorySlug, ...data } = product;
    const outcome = await createIfMissing(
      () => client.product.findUnique({ where: { slug: product.slug } }),
      async () => {
        const prod = await client.product.create({
          data: {
            ...data,
            categoryId: category.id,
            availableStock: data.totalStock,
            status: 'LIVE',
            publishedAt: new Date(),
          },
        });
        for (const img of images) {
          await client.productImage.create({
            data: {
              productId: prod.id,
              url: img.url,
              alt: img.alt,
              sortOrder: img.sortOrder,
              isPrimary: img.isPrimary,
            },
          });
        }
        return prod;
      },
    );
    if (outcome === 'created') created += 1;
  }
  seedLog('products', `${created}/${PRODUCTS.length} created`);
}
