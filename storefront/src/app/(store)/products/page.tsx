import React, { Suspense } from 'react';
import type { Metadata } from 'next';
import { catalogService } from '@/lib/api';
import { ProductGrid } from '@/features/catalog/ProductGrid';
import { ProductFilterBar } from '@/features/catalog/ProductFilterBar';
import { Sparkles, ShieldCheck, Truck, RefreshCw } from 'lucide-react';

export const metadata: Metadata = {
  title: 'كافة المنتجات والعروض الطبية',
  description: 'تصفح قائمة منتجات التخسيس ونحت القوام ومستحضرات العناية الطبيعية بالبشرة والشعر بخصومات حصرية وشحن سريع.',
};

export const instant = false;

interface ProductsPageProps {
  searchParams: Promise<{
    category?: string;
    sortBy?: 'popular' | 'price_asc' | 'price_desc' | 'rating' | 'newest';
    search?: string;
  }>;
}

export default async function ProductsPage({ searchParams }: ProductsPageProps) {
  const { category, sortBy, search } = await searchParams;

  const [products, categories] = await Promise.all([
    catalogService.getProducts({
      category,
      // newest so freshly published LIVE SKUs appear without waiting for sales rank
      sortBy: sortBy || 'newest',
      search,
      limit: 48,
    }),
    catalogService.getCategories(),
  ]);

  const activeCategory = category && category !== 'all'
    ? categories.find((c) => c.slug === category)
    : null;

  return (
    <div className="py-10 bg-[#fbf9f5]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        
        {/* Page Banner / Header */}
        <div className="mb-8 space-y-2">
          <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[#c49d68]">
            <Sparkles className="w-4 h-4" />
            <span>الكتالوج الطبي الشامل</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black text-[#13382c]">
            {search
              ? `نتائج البحث عن: "${search}"`
              : activeCategory
              ? activeCategory.name
              : 'جميع المنتجات الطبية والعلاجية'}
          </h1>
          <p className="text-xs sm:text-sm text-[#596b60]">
            تركيبات طبيعية 100% مختبرة سريرياً لضمان أعلى فاعلية وأمان بدون أي مواد كيميائية
          </p>
        </div>

        {/* Filter & Sorting Bar */}
        <Suspense fallback={<div className="h-16 bg-white rounded-2xl animate-pulse mb-8" />}>
          <ProductFilterBar
            currentCategory={category}
            currentSort={sortBy}
            categories={categories}
          />
        </Suspense>

        {/* Responsive Product Grid: col-12 mobile, col-6 tablet, 3-4 laptop/desktop */}
        <ProductGrid products={products} columns={4} />

        {/* Bottom Trust Strip */}
        <div className="mt-16 p-6 rounded-3xl bg-white border border-[#e5ded3] grid grid-cols-1 md:grid-cols-3 gap-6 text-center">
          <div className="flex flex-col items-center gap-2">
            <Truck className="w-7 h-7 text-[#13382c]" />
            <h4 className="text-sm font-bold text-[#13382c]">شحن سريع ومعاينة قبل الدفع</h4>
            <p className="text-xs text-[#596b60]">توصيل 24 - 48 ساعة لكافة محافظات مصر</p>
          </div>

          <div className="flex flex-col items-center gap-2">
            <ShieldCheck className="w-7 h-7 text-[#13382c]" />
            <h4 className="text-sm font-bold text-[#13382c]">مكونات مرخصة ومضمونة 100%</h4>
            <p className="text-xs text-[#596b60]">تحت إشراف أطباء وصيادلة متخصصين</p>
          </div>

          <div className="flex flex-col items-center gap-2">
            <RefreshCw className="w-7 h-7 text-[#13382c]" />
            <h4 className="text-sm font-bold text-[#13382c]">ضمان استرجاع واستبدال 14 يوماً</h4>
            <p className="text-xs text-[#596b60]">ثقة تامة في جودة وفاعلية النتائج</p>
          </div>
        </div>

      </div>
    </div>
  );
}
