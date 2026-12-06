import React from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { Category } from '@/types';
import { ArrowLeft, Sparkles } from 'lucide-react';

interface CategoriesSectionProps {
  categories: Category[];
}

export function CategoriesSection({ categories }: CategoriesSectionProps) {
  return (
    <section className="py-14 sm:py-20 bg-[#fbf9f5]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        
        {/* Section Header */}
        <div className="flex flex-col md:flex-row md:items-end justify-between mb-10 gap-4">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[#c49d68]">
              <Sparkles className="w-4 h-4" />
              <span>الأقسام المتخصصة</span>
            </div>
            <h2 className="text-2xl sm:text-3xl font-black text-[#13382c]">
              تصفح مجموعاتنا العلاجية الطبيعية
            </h2>
            <p className="text-xs sm:text-sm text-[#596b60]">
              حلول متكاملة مصممة خصيصاً لكل احتياجات الرشاقة ونضارة البشرة والعناية بالشعر
            </p>
          </div>

          <Link
            href="/products"
            className="inline-flex items-center gap-2 text-xs font-bold text-[#13382c] hover:text-[#c49d68] transition"
          >
            <span>عرض جميع المنتجات</span>
            <ArrowLeft className="w-4 h-4" />
          </Link>
        </div>

        {/* 
          Responsive Grid adhering strictly to user requirement:
          - Mobile: col-12 (grid-cols-1)
          - Tablet: col-6 (md:grid-cols-2)
          - Laptop/Desktop: lg:grid-cols-4
        */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
          {categories.map((cat) => (
            <Link
              key={cat.id}
              href={`/categories/${cat.slug}`}
              className="group relative rounded-2xl overflow-hidden bg-white border border-[#e5ded3] shadow-sm hover:shadow-xl transition-all duration-300 flex flex-col"
            >
              <div className="relative w-full aspect-4/3 overflow-hidden bg-[#f4efe6]">
                <Image
                  src={cat.image}
                  alt={cat.name}
                  fill
                  sizes="(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 25vw"
                  className="object-cover group-hover:scale-105 transition-transform duration-500"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent opacity-60 group-hover:opacity-80 transition-opacity" />
                <span className="absolute bottom-3 right-3 text-xs font-bold text-white bg-black/40 backdrop-blur-xs px-2.5 py-1 rounded-lg">
                  {cat.productCount} منتج
                </span>
              </div>

              <div className="p-4 flex-1 flex flex-col justify-between">
                <div className="space-y-1">
                  <h3 className="text-sm sm:text-base font-bold text-[#13382c] group-hover:text-[#c49d68] transition">
                    {cat.name}
                  </h3>
                  <p className="text-xs text-[#596b60] line-clamp-2">
                    {cat.description}
                  </p>
                </div>

                <div className="pt-3 mt-2 flex items-center justify-between text-xs font-bold text-[#13382c] group-hover:text-[#c49d68] transition">
                  <span>تصفح المنتجات</span>
                  <ArrowLeft className="w-3.5 h-3.5 group-hover:-translate-x-1 transition-transform" />
                </div>
              </div>
            </Link>
          ))}
        </div>

      </div>
    </section>
  );
}
