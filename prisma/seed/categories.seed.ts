import type { SeedClient } from './seed-utils.js';
import { createIfMissing, seedLog } from './seed-utils.js';

/**
 * Elixir Labs category tree.
 */
const CATEGORIES: Array<{ slug: string; nameAr: string; nameEn: string; sortOrder: number; image?: string; isActive: boolean }> = [
  { slug: 'skincare', nameAr: 'العناية بالبشرة والنضارة', nameEn: 'Skincare & Glow', sortOrder: 1, image: '/luxury_beauty_and_wellness_botanic.webp', isActive: true },
  { slug: 'slimming', nameAr: 'منتجات التخسيس ونحت القوام', nameEn: 'Slimming & Body Shaping', sortOrder: 2, image: '/luxury_minimalist_amber_and_frosted_glass_pump_bottle_cosmetic_skincare_facial.webp', isActive: true },
  { slug: 'haircare', nameAr: 'العناية بالشعر والكثافة', nameEn: 'Haircare & Density', sortOrder: 3, image: '/png.webp', isActive: true },
  { slug: 'bundles', nameAr: 'الباقات والعروض التوفيرية', nameEn: 'Bundles & Special Offers', sortOrder: 4, image: '/premium_sleek_matte_minimalist_jar_of_nutritional_wellness_dietary_carbohydrate.webp', isActive: true },
];

export async function seedCategories(client: SeedClient): Promise<void> {
  let created = 0;
  for (const category of CATEGORIES) {
    const outcome = await createIfMissing(
      () => client.category.findUnique({ where: { slug: category.slug } }),
      () => client.category.create({ data: category }),
    );
    if (outcome === 'created') created += 1;
  }
  seedLog('categories', `${created}/${CATEGORIES.length} created`);
}
