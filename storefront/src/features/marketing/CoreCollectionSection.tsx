// Server Component — static shell rendered on server, CollectionTabs handles interactivity
import React from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { Product, Category } from '@/types';
import { Gift, ArrowLeft } from 'lucide-react';

const CollectionTabs = dynamic(
  () => import('./CollectionTabs').then((m) => m.CollectionTabs),
  { ssr: true },
);

interface CoreCollectionSectionProps {
  products: Product[];
  categories?: Category[];
}

export function CoreCollectionSection({ products, categories }: CoreCollectionSectionProps) {
  return (
    <section id="collection" className="py-16 sm:py-24 bg-[#FAF8F5] border-b border-[#ebe6dd]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
        
        {/* Section Header */}
        <div className="space-y-2 text-right">
          <span className="text-xs font-bold text-[#c49d68]">مجموعات إكسير</span>
          <h2 className="text-2xl sm:text-3xl lg:text-4xl font-black text-[#0f281e]">
            مجموعتنا التأسيسية المختارة
          </h2>
          <p className="text-xs sm:text-sm text-[#596b60]">
            أفضل التركيبات التي لاقت إشادة واسعة من عملائنا لنتائجها الفورية والملموسة
          </p>
        </div>

        {/* Client Component: filter tabs + product grid + add-to-cart */}
        <CollectionTabs products={products} categories={categories} />

        {/* Special Offer Banner */}
        <div className="p-4 rounded-2xl bg-[#FFF9EE] border border-[#F0DFBE] flex items-center justify-between flex-col sm:flex-row gap-3 text-right">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-full bg-[#C5A880]/20 text-[#B3884D] flex items-center justify-center shrink-0">
              <Gift className="w-4 h-4" />
            </div>
            <p className="text-xs font-bold text-[#6B5024]">
              عروض الباقات والكوبونات تُطبَّق تلقائياً من الخادم عند إضافة المنتجات — لا حاجة لأكواد تجريبية ثابتة.
            </p>
          </div>

          <Link
            href="/products"
            className="text-xs font-black text-[#0f281e] hover:text-[#B3884D] transition flex items-center gap-1 shrink-0"
          >
            <span>تصفح كافة التركيبات</span>
            <ArrowLeft className="w-3.5 h-3.5" />
          </Link>
        </div>

      </div>
    </section>
  );
}
