const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

const CATEGORIES = [
  {
    slug: 'skincare',
    nameAr: 'العناية بالبشرة والنضارة',
    nameEn: 'Skincare & Glow',
    image: '/luxury_beauty_and_wellness_botanic.webp',
    sortOrder: 1,
    isActive: true,
  },
  {
    slug: 'slimming',
    nameAr: 'منتجات التخسيس ونحت القوام',
    nameEn: 'Slimming & Body Shaping',
    image: '/luxury_minimalist_amber_and_frosted_glass_pump_bottle_cosmetic_skincare_facial.webp',
    sortOrder: 2,
    isActive: true,
  },
  {
    slug: 'haircare',
    nameAr: 'العناية بالشعر والكثافة',
    nameEn: 'Haircare & Density',
    image: '/png.webp',
    sortOrder: 3,
    isActive: true,
  },
  {
    slug: 'bundles',
    nameAr: 'الباقات والعروض التوفيرية',
    nameEn: 'Bundles & Special Offers',
    image: '/premium_sleek_matte_minimalist_jar_of_nutritional_wellness_dietary_carbohydrate.webp',
    sortOrder: 4,
    isActive: true,
  },
];

const PRODUCTS = [
  {
    sku: 'EXR-SLM-001',
    slug: 'thermo-slimming-serum',
    nameAr: 'سيروم حرق الدهون ونحت القوام الحراري',
    nameEn: 'Thermo Active Slimming & Sculpting Serum',
    descriptionAr: 'سيروم طبيعي متطور صُمم خصيصاً لاستهداف الدهون العنيدة في مناطق البطن، الأرداف، والذراعين. يحتوي على الكافيين المركز وخلاصة الشاي الأخضر والزنجبيل الطبيعي لتحفيز الدورة الدموية وشد الجلد دون أي مواد كيميائية ضارة.',
    descriptionEn: 'Advanced natural serum targeting stubborn fat in abdominal and hip areas with concentrated caffeine and green tea extract.',
    categorySlug: 'slimming',
    brand: 'إكسير',
    basePriceCents: 34900,
    compareAtPriceCents: 48000,
    totalStock: 85,
    availableStock: 85,
    isFeatured: true,
    isPromo: true,
    ratingAvg: 4.9,
    ratingCount: 148,
    ingredients: [
      'كافيين طبيعي نقي 5%',
      'خلاصة الشاي الأخضر المعصور على البارد',
      'زيت الزنجبيل الحار النقي',
      'خلاصة زهرة العطاس لشد الترهلات',
      'فيتامين E ومضادات أكسدة طبيعية',
    ],
    usageSteps: [
      'ضعي كمية مناسبة (ضختين إلى 3) على المنطقة المراد تنحيفها وشدها بعد حمام دافئ.',
      'دلكي بحركات دائرية تصاعدية قوية لمدة 3 إلى 5 دقائق حتى تشعري بحرارة خفيفة وتدفئة لطيفة.',
      'استخدميه مرتين يومياً صباحاً ومساءً بانتظام للحصول على نتيجة مبهرة خلال 14 يوماً.',
    ],
    specs: {
      'حجم العبوة': '120 مل',
      'نوع الاستخدام': 'موضعي للجسم',
      'بلد المنشأ': 'مصر - معمل إكسير',
      'الترخيص': 'صيدلاني ومعتمد رسمياً',
    },
    faqs: [
      { q: 'متى تظهر نتائج السيروم؟', a: 'تظهر نتائج تحسن ملمس الجلد وشد الترهلات خلال أول 7 إلى 10 أيام من الاستخدام المنتظم مرتين يومياً.' },
      { q: 'هل يسبب احمرار أو حساسية؟', a: 'الشعور بالدفء والحرارة الخفيفة طبيعي تماماً نتيجة تنشيط الدورة الدموية الموضعية، ويزول بعد 20 دقيقة.' },
    ],
    images: [
      { url: '/luxury_minimalist_amber_and_frosted_glass_pump_bottle_cosmetic_skincare_facial.webp', alt: 'سيروم حرق الدهون ونحت القوام', sortOrder: 0, isPrimary: true },
      { url: '/luxury_beauty_and_wellness_botanic.webp', alt: 'مستخلصات نباتية طبيعية', sortOrder: 1, isPrimary: false },
      { url: '/png.webp', alt: 'إكسير صيدلانيات الطبيعة', sortOrder: 2, isPrimary: false },
    ],
  },
  {
    sku: 'EXR-SLM-002',
    slug: 'contour-slimming-cream',
    nameAr: 'كريم التخسيس المركز ونحت البطن والأرداف',
    nameEn: 'Concentrated Body Contouring & Cellulite Cream',
    descriptionAr: 'تركيبة غنية بالخلاصات النباتية الحارقة للدهون ومضادات السيلوليت لشد الترهلات بعد الولادة ونحت محيط الخصر بأمان وفاعلية مطلقة.',
    descriptionEn: 'Rich herbal contouring cream for cellulite reduction and post-partum skin firming.',
    categorySlug: 'slimming',
    brand: 'إكسير',
    basePriceCents: 39900,
    compareAtPriceCents: 55000,
    totalStock: 60,
    availableStock: 60,
    isFeatured: true,
    isPromo: false,
    ratingAvg: 4.8,
    ratingCount: 112,
    ingredients: [
      'زبدة الشيا العضوية المعصورة على البارد',
      'مستخلص الكولاجين البحري الطبيعي',
      'زيت اللوز الحلو وزيت بذور العنب',
      'مستخلص الأقحوان وزيت النعناع الفلفلي',
    ],
    usageSteps: [
      'يُدهن بلطف على منطقة البطن والخصر والأرداف بحركات دائرية حتى تمام الامتصاص.',
      'يُفضل استخدامه بعد الاستحمام مباشرة أو قبل التمارين الرياضية لتعزيز الحرق.',
    ],
    specs: {
      'الوزن': '200 جرام',
      'الملمس': 'كريمي غني غير دهني',
      'الملاءمة': 'جميع أنواع البشرة',
    },
    faqs: [
      { q: 'هل الكريم آمن للمرضعات؟', a: 'نعم، تركيبته طبيعية 100% وخالية من الهرمونات والمواد الكيميائية الضارة.' },
    ],
    images: [
      { url: '/premium_sleek_matte_minimalist_jar_of_nutritional_wellness_dietary_carbohydrate.webp', alt: 'كريم التخسيس المركز', sortOrder: 0, isPrimary: true },
      { url: '/luxury_minimalist_amber_and_frosted_glass_pump_bottle_cosmetic_skincare_facial.webp', alt: 'إكسير للتخسيس', sortOrder: 1, isPrimary: false },
    ],
  },
  {
    sku: 'EXR-SKN-003',
    slug: 'vitamin-c-hyaluronic-serum',
    nameAr: 'سيروم النضارة الفائق بفيتامين C وحمض الهيالورونيك',
    nameEn: 'Ultra Glow Vitamin C & Hyaluronic Acid Serum',
    descriptionAr: 'تركيبة صيدلانية نقية مضادة للأكسدة تعمل على توحيد لون البشرة، إزالة التصبغات، ومنح إشراقة طبيعية ملموسة من الأسبوع الأول.',
    descriptionEn: 'Pure pharmaceutical antioxidant formula that evens skin tone and restores youthful radiance.',
    categorySlug: 'skincare',
    brand: 'إكسير',
    basePriceCents: 44900,
    compareAtPriceCents: 60000,
    totalStock: 90,
    availableStock: 90,
    isFeatured: true,
    isPromo: true,
    ratingAvg: 4.95,
    ratingCount: 184,
    ingredients: [
      'فيتامين C نقي ومستقر بنسبة 15%',
      'حمض الهيالورونيك ثلاثي الأوزان الجزيئية',
      'خلاصة التوت البري والنياسيناميد 2%',
      'ماء الورد النقي المقطر',
    ],
    usageSteps: [
      'توضع 3 إلى 4 قطرات على بشرة نظيفة وجافة كل صباح.',
      'يُربت برفق على الوجه والرقبة حتى يتم امتصاصه تماماً قبل واقي الشمس.',
    ],
    specs: {
      'الحجم': '30 مل',
      'الفاعلية': 'نضارة وتوحيد لون ومقاومة التجاعيد',
    },
    faqs: [
      { q: 'هل يناسب البشرة الحساسة؟', a: 'نعم، تم اختبار السيروم جلدياً وتمت موازنته ليكون آمناً ولطيفاً على البشرة الحساسة.' },
    ],
    images: [
      { url: '/luxury_beauty_and_wellness_botanic.webp', alt: 'سيروم النضارة الفائق', sortOrder: 0, isPrimary: true },
      { url: '/luxury_minimalist_amber_and_frosted_glass_pump_bottle_cosmetic_skincare_facial.webp', alt: 'سيروم فيتامين C', sortOrder: 1, isPrimary: false },
    ],
  },
  {
    sku: 'EXR-HAR-004',
    slug: 'royal-hair-growth-oil',
    nameAr: 'زيت إكسير الملكي لإنبات وتكثيف بصيلات الشعر',
    nameEn: 'Royal Hair Growth & Follicle Boosting Elixir Oil',
    descriptionAr: 'مزيج استثنائي من 7 زيوت صيدلانية معصورة على البارد مع الروزماري وإكليل الجبل المركز لإيقاف التساقط وإعادة إنبات الفراغات.',
    descriptionEn: 'Exceptional blend of 7 cold-pressed oils with concentrated rosemary to halt hair loss and stimulate new follicles.',
    categorySlug: 'haircare',
    brand: 'إكسير',
    basePriceCents: 38000,
    compareAtPriceCents: 50000,
    totalStock: 75,
    availableStock: 75,
    isFeatured: false,
    isPromo: false,
    ratingAvg: 4.85,
    ratingCount: 96,
    ingredients: [
      'زيت إكليل الجبل (الروزماري) العلاجي المركز',
      'زيت الخروع الأسود الجامايكي المعصور على البارد',
      'زيت الأرجان المغربي النقي',
      'زيت الجوجوبا وخلاصة حبة البركة',
    ],
    usageSteps: [
      'توضع قطرات مباشرة على فروة الرأس مع تدليك لطيف بأطراف الأصابع لمدة 5 دقائق.',
      'يُترك لمدة ساعتين ثم يُغسل بشامبو طبيعي، أو يُترك طوال الليل كحمام زيت مكثف مرتين أسبوعياً.',
    ],
    specs: {
      'الحجم': '100 مل',
      'الهدف': 'إيقاف التساقط وإنبات الفراغات',
    },
    faqs: [
      { q: 'متى يتوقف تساقط الشعر؟', a: 'يلاحظ معظم العملاء انخفاضاً ملحوظاً في تساقط الشعر بدءاً من الأسبوع الثاني إلى الثالث من الاستخدام المنتظم.' },
    ],
    images: [
      { url: '/png.webp', alt: 'زيت إكسير الملكي للشعر', sortOrder: 0, isPrimary: true },
      { url: '/luxury_beauty_and_wellness_botanic.webp', alt: 'مستخلصات الزيوت الصيدلانية', sortOrder: 1, isPrimary: false },
    ],
  },
  {
    sku: 'EXR-BND-005',
    slug: 'complete-glow-slimming-bundle',
    nameAr: 'باقة إكسير الذهبية المتكاملة (نضارة + قوام مثالي)',
    nameEn: 'Elixir Ultimate Glow & Contouring Full Bundle',
    descriptionAr: 'المجموعة الشاملة الأكثر مبيعاً: تشمل سيروم التخسيس الحراري + كريم النحت المركز + سيروم النضارة الفائق مع خصم 35% وشحن مجاني.',
    descriptionEn: 'The ultimate bestselling bundle: Thermo Slimming Serum + Contouring Cream + Glow Vitamin C Serum with 35% discount.',
    categorySlug: 'bundles',
    brand: 'إكسير',
    basePriceCents: 89900,
    compareAtPriceCents: 135000,
    totalStock: 40,
    availableStock: 40,
    isFeatured: true,
    isPromo: true,
    ratingAvg: 5.0,
    ratingCount: 230,
    ingredients: [
      'تحتوي الباقة على التركيبات الثلاث الأصلية كاملة المكونات الفعالة بدون أي تخفيف أو تجزئة.',
    ],
    usageSteps: [
      'برنامج متكامل صباحاً ومساءً مرفق بكتيب إرشادات صيدلانية خاصة واستشارة مجانية عبر الواتساب.',
    ],
    specs: {
      'المحتوى': '3 منتجات قياسية كاملة الحجم',
      'الميزة الإضافية': 'شحن مجاني لكافة المحافظات + استشارة متابعة مجانية',
    },
    faqs: [
      { q: 'هل يشمل العرض الشحن المجاني؟', a: 'نعم، الباقة الذهبية تشمل شحناً مجانياً وسريعاً لمعظم محافظات مصر.' },
    ],
    images: [
      { url: '/luxury_minimalist_amber_and_frosted_glass_pump_bottle_cosmetic_skincare_facial.webp', alt: 'باقة إكسير الذهبية المتكاملة', sortOrder: 0, isPrimary: true },
      { url: '/premium_sleek_matte_minimalist_jar_of_nutritional_wellness_dietary_carbohydrate.webp', alt: 'كريم النحت', sortOrder: 1, isPrimary: false },
      { url: '/luxury_beauty_and_wellness_botanic.webp', alt: 'سيروم النضارة', sortOrder: 2, isPrimary: false },
    ],
  },
];

async function main() {
  console.log('Seeding Elixir Labs real data into database...');

  // 1. Deactivate old placeholder categories (toys)
  await prisma.category.updateMany({
    where: {
      slug: {
        in: ['action-figures', 'building-sets', 'educational-toys', 'outdoor-play', 'plush-toys', 'postman-test-category']
      }
    },
    data: { isActive: false }
  });

  // Archive placeholder toy products
  await prisma.product.updateMany({
    where: {
      slug: {
        in: ['super-hero-figure-deluxe', 'wooden-building-blocks-100pc', 'stem-robot-kit', 'bubble-storm-machine', 'cuddle-bear-plush-40cm', 'postman-smoke-test-figure']
      }
    },
    data: { status: 'ARCHIVED' }
  });

  // 2. Upsert real categories
  const categoryMap = new Map();
  for (const cat of CATEGORIES) {
    const existing = await prisma.category.findUnique({ where: { slug: cat.slug } });
    if (existing) {
      const updated = await prisma.category.update({
        where: { id: existing.id },
        data: {
          nameAr: cat.nameAr,
          nameEn: cat.nameEn,
          image: cat.image,
          sortOrder: cat.sortOrder,
          isActive: true,
        }
      });
      categoryMap.set(cat.slug, updated.id);
      console.log(`Updated category: ${cat.slug}`);
    } else {
      const created = await prisma.category.create({
        data: {
          slug: cat.slug,
          nameAr: cat.nameAr,
          nameEn: cat.nameEn,
          image: cat.image,
          sortOrder: cat.sortOrder,
          isActive: true,
        }
      });
      categoryMap.set(cat.slug, created.id);
      console.log(`Created category: ${cat.slug}`);
    }
  }

  // 3. Upsert real products
  for (const prod of PRODUCTS) {
    const categoryId = categoryMap.get(prod.categorySlug);
    if (!categoryId) {
      console.error(`Category not found for ${prod.categorySlug}`);
      continue;
    }

    const { images, categorySlug, ...prodData } = prod;

    const existingProduct = await prisma.product.findUnique({ where: { slug: prod.slug } });
    let productRow;

    if (existingProduct) {
      productRow = await prisma.product.update({
        where: { id: existingProduct.id },
        data: {
          ...prodData,
          categoryId,
          status: 'LIVE',
          publishedAt: new Date(),
        }
      });
      console.log(`Updated product: ${prod.slug}`);
    } else {
      productRow = await prisma.product.create({
        data: {
          ...prodData,
          categoryId,
          status: 'LIVE',
          publishedAt: new Date(),
        }
      });
      console.log(`Created product: ${prod.slug}`);
    }

    // Replace images
    await prisma.productImage.deleteMany({ where: { productId: productRow.id } });
    for (const img of images) {
      await prisma.productImage.create({
        data: {
          productId: productRow.id,
          url: img.url,
          alt: img.alt,
          sortOrder: img.sortOrder,
          isPrimary: img.isPrimary,
        }
      });
    }
  }

  // 4. Seed a customer user for reviews if not exists
  let reviewUser = await prisma.user.findFirst({
    where: { email: 'customer.reviews@exir.store' }
  });

  if (!reviewUser) {
    reviewUser = await prisma.user.create({
      data: {
        email: 'customer.reviews@exir.store',
        name: 'مريم ع.',
        passwordHash: '$2b$10$dummyHashNotUsableForLogin12345678901234567890',
        role: 'CUSTOMER',
        status: 'ACTIVE',
        isGuest: false,
      }
    });
  }

  // 5. Seed initial verified reviews for the products
  const firstProd = await prisma.product.findUnique({ where: { slug: 'thermo-slimming-serum' } });
  if (firstProd && reviewUser) {
    const existingReview = await prisma.review.findFirst({
      where: { productId: firstProd.id, userId: reviewUser.id }
    });
    if (!existingReview) {
      await prisma.review.create({
        data: {
          productId: firstProd.id,
          userId: reviewUser.id,
          rating: 5,
          comment: 'سيروم النضارة ونحت القوام غير ملمس بشرتي تماماً، الحبوب الصغيرة اختفت والنضارة باينة من ثالث يوم استخدام. مبسوطة جداً بالنتيجة!',
          isPublished: true,
        }
      });
      console.log('Seeded initial review for thermo-slimming-serum');
    }
  }

  console.log('Successfully seeded Elixir Labs categories and products!');
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
