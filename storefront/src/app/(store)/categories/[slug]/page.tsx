import React, { Suspense } from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { catalogService } from '@/lib/api';
import { ensureStaticParams, isBuildPlaceholder } from '@/lib/static-params';
import { ProductGrid } from '@/features/catalog/ProductGrid';
import { ProductFilterBar } from '@/features/catalog/ProductFilterBar';
import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';

export const instant = false;

interface CategoryPageProps {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ sortBy?: 'popular' | 'price_asc' | 'price_desc' | 'rating' }>;
}

export async function generateStaticParams() {
  const categories = await catalogService.getCategories();
  return ensureStaticParams(categories.map((c) => ({ slug: c.slug })));
}

export async function generateMetadata({ params }: CategoryPageProps): Promise<Metadata> {
  const { slug } = await params;
  if (isBuildPlaceholder(slug)) {
    return { title: 'القسم', robots: { index: false, follow: false } };
  }
  const category = await catalogService.getCategoryBySlug(slug);

  if (!category) {
    return { title: 'القسم غير موجود' };
  }

  return {
    title: `${category.name} | إكسير`,
    description: category.description,
  };
}

export default async function CategoryPage({ params, searchParams }: CategoryPageProps) {
  const { slug } = await params;
  if (isBuildPlaceholder(slug)) notFound();

  const { sortBy } = await searchParams;

  const [category, categories] = await Promise.all([
    catalogService.getCategoryBySlug(slug),
    catalogService.getCategories(),
  ]);

  if (!category) {
    notFound();
  }

  const products = await catalogService.getProducts({
    category: slug,
    sortBy: sortBy || 'popular',
  });

  return (
    <div className="py-10 bg-[#fbf9f5]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        
        {/* Breadcrumb */}
        <div className="flex items-center gap-2 text-xs text-[#596b60] mb-6">
          <Link href="/" className="hover:text-[#13382c]">الرئيسية</Link>
          <ChevronLeft className="w-3.5 h-3.5" />
          <Link href="/products" className="hover:text-[#13382c]">المنتجات</Link>
          <ChevronLeft className="w-3.5 h-3.5" />
          <span className="text-[#13382c] font-bold">{category.name}</span>
        </div>

        {/* Category Header Banner */}
        <div className="mb-8 p-6 sm:p-10 rounded-3xl bg-gradient-to-r from-[#13382c] to-[#0a2119] text-white space-y-3">
          <span className="px-3 py-1 rounded-full bg-white/10 text-xs font-bold text-[#c49d68]">
            {category.productCount} منتج متوفر
          </span>
          <h1 className="text-2xl sm:text-3xl lg:text-4xl font-black">
            {category.name}
          </h1>
          <p className="text-xs sm:text-sm text-[#fbf9f5]/80 max-w-2xl leading-relaxed">
            {category.description}
          </p>
        </div>

        {/* Filter Bar */}
        <Suspense fallback={<div className="h-16 bg-white rounded-2xl animate-pulse mb-8" />}>
          <ProductFilterBar
            currentCategory={slug}
            currentSort={sortBy}
            categories={categories}
          />
        </Suspense>

        {/* Responsive Product Grid */}
        <ProductGrid products={products} columns={4} />

      </div>
    </div>
  );
}
