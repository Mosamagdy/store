/**
 * Extra seed for Round-3: 40+ products, users, coupons/offers, stock extremes.
 */
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const __dirname = dirname(fileURLToPath(import.meta.url));
const infra = JSON.parse(readFileSync(join(__dirname, '.infra.json'), 'utf8'));
process.env.DATABASE_URL = infra.databaseUrl;

const require = createRequire(join(__dirname, '../backend/package.json'));
const { PrismaClient } = require('@prisma/client');
const argon2 = require('argon2');

const prisma = new PrismaClient();

async function hash(pw) {
  return argon2.hash(pw, { type: argon2.argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 });
}

async function upsertUser({ email, password, name, role, blocked = false }) {
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    if (blocked && existing.status !== 'BLOCKED') {
      return prisma.user.update({ where: { id: existing.id }, data: { status: 'BLOCKED' } });
    }
    return existing;
  }
  return prisma.user.create({
    data: {
      email,
      passwordHash: await hash(password),
      name,
      role,
      status: blocked ? 'BLOCKED' : 'ACTIVE',
    },
  });
}

async function main() {
  const cats = await prisma.category.findMany();
  if (!cats.length) throw new Error('no categories — run npm run seed first');

  const users = {
    admin: await upsertUser({
      email: 'admin@exir.test',
      password: 'R3-Admin-Passw0rd-NotPlaceholder!',
      name: 'R3 Admin',
      role: 'ADMIN',
    }),
    staff: await upsertUser({
      email: 'staff@exir.test',
      password: 'R3-Staff-Passw0rd-NotPlaceholder!',
      name: 'R3 Staff',
      role: 'STAFF',
    }),
    customer: await upsertUser({
      email: 'customer@exir.test',
      password: 'R3-Customer-Passw0rd!',
      name: 'R3 Customer',
      role: 'CUSTOMER',
    }),
    customer2: await upsertUser({
      email: 'customer2@exir.test',
      password: 'R3-Customer2-Passw0rd!',
      name: 'R3 Customer Two',
      role: 'CUSTOMER',
    }),
    blocked: await upsertUser({
      email: 'blocked@exir.test',
      password: 'R3-Blocked-Passw0rd!',
      name: 'R3 Blocked',
      role: 'CUSTOMER',
      blocked: true,
    }),
  };

  let created = 0;
  for (let i = 1; i <= 45; i++) {
    const slug = `r3-product-${String(i).padStart(2, '0')}`;
    const exists = await prisma.product.findUnique({ where: { slug } });
    if (exists) continue;
    const cat = cats[i % cats.length];
    let totalStock = 20 + (i % 30);
    let status = 'LIVE';
    let scheduledAt = null;
    let publishedAt = new Date();
    if (i === 1) totalStock = 1;
    if (i === 2) totalStock = 3;
    if (i === 3) {
      status = 'DRAFT';
      publishedAt = null;
    }
    if (i === 4) {
      status = 'SCHEDULED';
      publishedAt = null;
      scheduledAt = new Date(Date.now() + 20_000);
    }
    await prisma.product.create({
      data: {
        sku: `R3-${String(i).padStart(3, '0')}`,
        slug,
        nameEn: i === 5 ? 'R3 Bundle Pack' : `R3 Product ${i}`,
        nameAr: i === 5 ? 'باقة آر3' : `منتج آر3 رقم ${i}`,
        descriptionEn: `Seeded product ${i} for full-cycle QA`,
        descriptionAr: `منتج تجريبي رقم ${i} لدورة الاختبار الكاملة`,
        brand: 'Elixir',
        categoryId: cat.id,
        basePriceCents: 10000 + i * 100,
        compareAtPriceCents: 15000 + i * 100,
        totalStock,
        availableStock: totalStock,
        soldCount: 0,
        status,
        publishedAt,
        scheduledAt,
        isFeatured: i % 7 === 0,
        isPromo: i === 5 || i % 11 === 0,
        images: {
          create: [
            {
              url: '/luxury_beauty_and_wellness_botanic.webp',
              alt: `R3 ${i}`,
              sortOrder: 0,
              isPrimary: true,
            },
          ],
        },
      },
    });
    created += 1;
  }

  const coupons = [
    {
      code: 'R3PERCENT10',
      type: 'PERCENT',
      value: 10,
      usageLimit: null,
      perUserLimit: 5,
      firstOrderOnly: false,
      maxDiscountCents: 20000,
      minSubtotalCents: null,
    },
    {
      code: 'R3FIXED50',
      type: 'FIXED',
      value: 5000,
      usageLimit: null,
      perUserLimit: 2,
      firstOrderOnly: false,
      maxDiscountCents: null,
      minSubtotalCents: 20000,
    },
    {
      code: 'R3FREESHIP',
      type: 'FREE_SHIPPING',
      value: 0,
      usageLimit: null,
      perUserLimit: 3,
      firstOrderOnly: false,
      maxDiscountCents: null,
      minSubtotalCents: null,
    },
    {
      code: 'R3ONCE',
      type: 'PERCENT',
      value: 20,
      usageLimit: 1,
      perUserLimit: 1,
      firstOrderOnly: false,
      maxDiscountCents: 30000,
      minSubtotalCents: null,
    },
    {
      code: 'R3FIRST',
      type: 'PERCENT',
      value: 15,
      usageLimit: null,
      perUserLimit: 1,
      firstOrderOnly: true,
      maxDiscountCents: 25000,
      minSubtotalCents: null,
    },
  ];
  for (const c of coupons) {
    const exists = await prisma.coupon.findUnique({ where: { code: c.code } });
    if (exists) continue;
    await prisma.coupon.create({
      data: {
        ...c,
        isActive: true,
        startsAt: new Date(),
        endsAt: null,
      },
    });
  }

  const required = await prisma.product.findFirst({
    where: { slug: 'r3-product-06', deletedAt: null },
  });
  const gift = await prisma.product.findFirst({
    where: { slug: 'r3-product-07', deletedAt: null },
  });
  if (required && gift) {
    const existingOffer = await prisma.offer.findFirst({ where: { name: 'R3 MaxUses1 Gift' } });
    if (!existingOffer) {
      const offer = await prisma.offer.create({
        data: {
          name: 'R3 MaxUses1 Gift',
          type: 'GIFT',
          startsAt: new Date(Date.now() - 60_000),
          endsAt: new Date(Date.now() + 7 * 86400_000),
          isActive: true,
          priority: 100,
          maxUses: 1,
          usedCount: 0,
        },
      });
      await prisma.offerRule.create({
        data: {
          offerId: offer.id,
          requiredProductId: required.id,
          requiredQuantity: 1,
          giftProductId: gift.id,
          giftQuantity: 1,
        },
      });
    }
  }

  const productCount = await prisma.product.count({ where: { deletedAt: null } });
  console.log(
    JSON.stringify(
      {
        users: Object.fromEntries(Object.entries(users).map(([k, u]) => [k, u.email])),
        productsCreatedThisRun: created,
        productCount,
      },
      null,
      2,
    ),
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
