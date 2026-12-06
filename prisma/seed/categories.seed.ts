import type { SeedClient } from './seed-utils.js';
import { createIfMissing, seedLog } from './seed-utils.js';

/**
 * Elixir Labs category tree — cosmetics, skincare, personal care, pharmaceutical.
 */
const CATEGORIES: Array<{
  slug: string;
  nameAr: string;
  nameEn: string;
  sortOrder: number;
  image?: string;
  isActive: boolean;
}> = [
  {
    slug: 'personal-care',
    nameAr: 'منتجات العناية الشخصية',
    nameEn: 'Personal Care Products',
    sortOrder: 1,
    isActive: true,
  },
  {
    slug: 'skin-care',
    nameAr: 'العناية بالبشرة',
    nameEn: 'Skin Care',
    sortOrder: 2,
    isActive: true,
  },
  {
    slug: 'hair-care',
    nameAr: 'العناية بالشعر',
    nameEn: 'Hair Care',
    sortOrder: 3,
    isActive: true,
  },
  {
    slug: 'baby-care',
    nameAr: 'العناية بالطفل',
    nameEn: 'Baby Care',
    sortOrder: 4,
    isActive: true,
  },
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
