/**
 * QA-0016 fixtures for live Playwright 410 / 409.
 * Refuses to write unless the database name contains "test".
 *
 * stdout: {"goneSlug":"...","soldOutSku":"..."}
 */
import { PrismaClient } from '@prisma/client';

function databaseName(url) {
  return decodeURIComponent(new URL(url).pathname.replace(/^\//, '').split('/')[0] || '');
}

const url = (process.env.TEST_DATABASE_URL || '').trim();
if (!url) {
  console.error('TEST_DATABASE_URL is unset or does not contain "test"');
  process.exit(2);
}
let name = '';
try {
  name = databaseName(url);
} catch {
  console.error('TEST_DATABASE_URL is not a valid connection string');
  process.exit(2);
}
if (!name.toLowerCase().includes('test')) {
  console.error(`Refusing to seed "${name}": TEST_DATABASE_URL database name must contain "test"`);
  process.exit(2);
}

const GONE_SLUG = 'qa-0016-gone';
const SOLD_SLUG = 'qa-0016-soldout';
const SOLD_SKU = 'QA0016-SOLDOUT';

process.env.DIRECT_URL = url;
const prisma = new PrismaClient({ datasources: { db: { url } } });

try {
  const category = await prisma.category.upsert({
    where: { slug: 'qa-0016-cat' },
    update: {},
    create: { slug: 'qa-0016-cat', nameEn: 'QA 0016', nameAr: 'اختبار' },
  });

  await prisma.shippingZone.upsert({
    where: { code: 'cairo' },
    update: { isActive: true },
    create: {
      code: 'cairo',
      nameEn: 'Cairo',
      nameAr: 'القاهرة',
      shippingCostCents: 4000,
      isActive: true,
    },
  });

  await prisma.product.upsert({
    where: { slug: GONE_SLUG },
    update: { deletedAt: new Date(), status: 'LIVE' },
    create: {
      sku: 'QA0016-GONE',
      slug: GONE_SLUG,
      nameEn: 'Gone',
      nameAr: 'محذوف',
      basePriceCents: 1000,
      status: 'LIVE',
      categoryId: category.id,
      totalStock: 0,
      availableStock: 0,
      reservedStock: 0,
      deletedAt: new Date(),
    },
  });

  await prisma.product.upsert({
    where: { slug: SOLD_SLUG },
    update: {
      deletedAt: null,
      status: 'LIVE',
      availableStock: 0,
      totalStock: 0,
      reservedStock: 0,
      sku: SOLD_SKU,
    },
    create: {
      sku: SOLD_SKU,
      slug: SOLD_SLUG,
      nameEn: 'Sold out',
      nameAr: 'نفد',
      basePriceCents: 1000,
      status: 'LIVE',
      categoryId: category.id,
      totalStock: 0,
      availableStock: 0,
      reservedStock: 0,
    },
  });

  process.stdout.write(JSON.stringify({ goneSlug: GONE_SLUG, soldOutSku: SOLD_SKU }) + '\n');
} finally {
  await prisma.$disconnect();
}
