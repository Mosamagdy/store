# Elixir Storefront (إكسير)

متجر إلكتروني لتركيبات **Elixir / إكسير** مبني بـ **Next.js 16 (App Router)**، مع دعم كامل للعربية (RTL) وBFF httpOnly auth وربط NestJS عبر `NEXT_PUBLIC_API_URL`.

---

## 🌟 مميزات المعمارية والتصميم

1. **تصميم متجاوب 100% (Responsive Design)**:
   - **الموبايل (< 768px)**: جميع العناصر والبطاقات بعرض كامل `col-12` (`grid-cols-1`).
   - **التابلت (768px - 1024px)**: عمودين متوازيين `col-6` (`md:grid-cols-2`).
   - **اللابتوب والشاشات الكبيرة (>= 1024px)**: 3 إلى 4 أعمدة مطابقة تماماً للتصاميم الفاخرة المرفقة (`lg:grid-cols-3` أو `xl:grid-cols-4`).

2. **أعلى معايير السرعة والـ SEO (100% Core Web Vitals)**:
   - **Server Components (RSC)**: توليد الصفحات الرئيسية والكتالوج وتفاصيل المنتج والمقالات على السيرفر مباشرة pre-rendered بدون إرسال جافاسكريبت زائد للمتصفح.
   - **Structured Data (JSON-LD)**: دعم Schema.org للمنتجات (`Product Schema`)، الأسئلة الشائعة (`FAQPage Schema`)، المقالات (`MedicalWebPage Schema`)، وبيانات المؤسسة.
   - خريطة موقع ديناميكية (`src/app/sitemap.ts`) وملف توجيه محركات البحث (`src/app/robots.ts`).
   - خط **Cairo** المحسّن عبر `next/font/google` مع دعم `display: swap` وانعدام أي Layout Shift (CLS = 0).

3. **سلة مشتريات وطلب سريع فائق التحويل (High Conversion)**:
   - سلة جانبية تفاعلية منزلقة (`CartDrawer`) لا تسبب إعادة تحميل الصفحة.
   - شريط مجاني للشحن وتطبيق كوبونات الخصم عبر واجهة `/cart/coupon` (بدون أكواد ثابتة في الواجهة).
   - صفحة إتمام الطلب بنظام الدفع عند الاستلام مع المعاينة قبل السداد لكافة محافظات مصر.

4. **طبقة API + BFF**:
   - استدعاءات الكتالوج/السلة/الدفع عبر `src/lib/api/` ضد NestJS (`NEXT_PUBLIC_API_URL`).
   - مصادقة الضيوف عبر `/api/auth/*` (httpOnly `sf_at`/`sf_rt`) وبروكسي `/api/v1/*`.
   - المحاكاة (`mock-data`) تُحمَّل ديناميكياً فقط عندما يُسمح بالمocks محلياً — ليست مسار الإنتاج.

---

## 📂 هيكلية المشروع (Project Structure)

```text
storefront/
├── src/
│   ├── app/
│   │   ├── (store)/
│   │   │   ├── layout.tsx                # ترويسة وتذييل المتجر
│   │   │   ├── page.tsx                  # الصفحة الرئيسية
│   │   │   ├── products/
│   │   │   │   ├── page.tsx              # صفحة كل المنتجات
│   │   │   │   └── [slug]/page.tsx       # تفاصيل المنتج ومعرض الصور والتبويبات
│   │   │   ├── categories/[slug]/page.tsx# صفحة التصنيف الفردي
│   │   │   ├── cart/page.tsx             # صفحة سلة المشتريات
│   │   │   └── checkout/page.tsx         # صفحة الدفع السريع والدفع عند الاستلام
│   │   ├── (content)/
│   │   │   ├── layout.tsx
│   │   │   └── blog/
│   │   │       ├── page.tsx              # المدونة والمقالات الطبية
│   │   │       └── [slug]/page.tsx       # المقال وقراءته
│   │   ├── layout.tsx                    # Root Layout مع خط Cairo واتجاه RTL
│   │   ├── globals.css                   # ألوان وهوية المتجر وتصميم Tailwind v4
│   │   ├── not-found.tsx                 # صفحة 404 مخصصة
│   │   ├── error.tsx                     # معالجة الأخطاء
│   │   ├── sitemap.ts                    # خريطة الموقع لمحركات البحث
│   │   └── robots.ts                     # ملف Robots.txt
│   │
│   ├── components/
│   │   └── layout/
│   │       ├── Header.tsx                # الترويسة وشريط الإعلانات وشريط البحث
│   │       ├── Footer.tsx                # التذييل الغني ومعلومات الضمان والتواصل
│   │       └── CartDrawer.tsx            # السلة المنزلقة التفاعلية
│   │
│   ├── features/
│   │   ├── catalog/                      # كروت المنتجات وشبكة العرض والفلاتر
│   │   ├── product-details/              # معرض الصور، منتقي الأحجام، التبويبات
│   │   └── marketing/                    # سكشن البطل، الطبيب، الآراء، والأسئلة الشائعة
│   │
│   ├── lib/
│   │   ├── api/                          # عميل NestJS ومساعدات BFF
│   │   ├── mock-data/                    # بدائل محلية فقط عند NEXT_PUBLIC_USE_MOCKS
│   │   └── utils/                        # دوال التنسيق والعملة
│   │
│   ├── providers/                        # موفر السلة والتخزين المحلي CartProvider
│   └── types/                            # تعريفات النماذج DTOs متطابقة مع NestJS
```

---

## 🚀 تشغيل المشروع وتطويره

### 1. تشغيل بيئة التطوير المحلية:
```bash
npm run dev
```
افتح المتصفح على: [http://localhost:3000](http://localhost:3000)

### 2. فحص البناء والتأكد من جودة الكود والـ TypeScript:
```bash
npm run build
```

---

## البيئة

انسخ `.env.example` إلى `.env.local`.

| المتغير | الإنتاج |
| --- | --- |
| `NEXT_PUBLIC_API_URL` | مطلوب (يشمل `/api/v1`) |
| `NEXT_PUBLIC_SITE_URL` | مطلوب، بدون شرطة مائلة أخيرة |
| `NEXT_PUBLIC_USE_MOCKS` | يجب ألا يكون `true`. في `NODE_ENV=production` تُتجاهل المحاكاة دائماً (`mocksAllowed()`) |
| `REVALIDATION_SECRET` | يطابق سر الباك إند |

الكتالوج والسلة والدفع تُقرأ من واجهة NestJS. مجلد `src/lib/mock-data/` ليس طبقة البيانات الأساسية؛ يُحمَّل فقط خارج الإنتاج عندما `NEXT_PUBLIC_USE_MOCKS=true`.
