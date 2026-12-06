'use client';

import { useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { Product, Category } from '@/types';
import { useCart } from '@/providers/CartProvider';
import { useRealtimeCatalog } from '@/providers/RealtimeSyncProvider';
import { formatPrice } from '@/lib/utils';
import { ShoppingBag, Check } from 'lucide-react';

const DEFAULT_TABS = [
  { id: 'all', name: 'الكل' },
  { id: 'skincare', name: 'العناية بالبشرة' },
  { id: 'slimming', name: 'التخسيس والنحت' },
  { id: 'haircare', name: 'العناية بالشعر' },
];

interface CollectionTabsProps {
  products: Product[];
  categories?: Category[];
}

export function CollectionTabs({ products: initialProducts, categories }: CollectionTabsProps) {
  const { addItem } = useCart();
  const { getLiveProductsList } = useRealtimeCatalog();
  const products = getLiveProductsList(initialProducts);
  const [activeTab, setActiveTab] = useState('all');
  const [addedId, setAddedId] = useState<string | null>(null);

  const tabs = categories && categories.length > 0
    ? [{ id: 'all', name: 'الكل' }, ...categories.map((c) => ({ id: c.slug, name: c.name }))]
    : DEFAULT_TABS;

  const filtered =
    activeTab === 'all'
      ? products
      : products.filter((p) => {
          const cat = typeof p.category === 'string' ? p.category.toLowerCase() : '';
          return cat === activeTab.toLowerCase();
        });
        

  const handleAdd = (product: Product) => {
    addItem(product, product.variants[0], 1);
    setAddedId(product.id);
    setTimeout(() => setAddedId(null), 1800);
  };

  return (
    <>
      {/* Filter Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`px-4 py-2 rounded-full text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
              activeTab === tab.id
                ? 'bg-[#0f281e] text-white shadow-xs'
                : 'bg-white text-[#596b60] border border-[#ebe6dd] hover:bg-[#f4efe6]'
            }`}
          >
            {tab.name}
          </button>
        ))}
      </div>

      {/* Product Grid
          - Mobile: col-12 (grid-cols-1)
          - Tablet: col-6 (md:grid-cols-2)
          - Desktop: 3 columns (lg:grid-cols-3)
      */}
      {filtered.length === 0 ? (
        <div className="py-12 text-center bg-white rounded-3xl border border-[#ebe6dd] p-8 space-y-4">
          <p className="text-sm font-bold text-[#0f281e]">لا توجد تركيبات متوفرة حالياً في هذا القسم</p>
          <button
            onClick={() => setActiveTab('all')}
            className="px-6 py-2.5 rounded-full bg-[#0f281e] text-white text-xs font-bold hover:bg-[#1a3d2f] transition shadow-xs cursor-pointer"
          >
            عرض كافة التركيبات
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 sm:gap-8">
          {filtered.map((p) => {
            
            const isAdded = addedId === p.id;
            const productImage = p.thumbnail || (Array.isArray(p.images) && p.images[0]) || '/luxury_minimalist_amber_and_frosted_glass_pump_bottle_cosmetic_skincare_facial.webp';
            return (
              <div
                key={p.id}
                className="bg-white rounded-3xl p-5 border border-[#ebe6dd] shadow-xs hover:shadow-xl transition-all duration-300 flex flex-col justify-between group"
              >
                <div>
                  {/* Product Image */}
                  
                  <Link
                    href={`/products/${p.slug}`}
                    prefetch={true}
                    className="relative w-full aspect-4/3 rounded-2xl overflow-hidden bg-[#FAF8F5] border border-[#ebe6dd] block mb-4"
                    aria-label={`عرض تفاصيل ${p.name}`}
                  >
                    <Image
                      src={productImage}
                      alt={p.name}
                      fill
                      loading="lazy"
                      sizes="(max-width: 640px) 90vw, (max-width: 1024px) 50vw, 380px"
                      className="object-cover group-hover:scale-105 transition-transform duration-500"
                    />
                    {p.badge && (
                      <span className="absolute top-3 right-3 px-3 py-1 rounded-full text-[11px] font-bold bg-[#0f281e] text-white shadow-xs">
                        {p.badge}
                      </span>
                    )}
                  </Link>

                  {/* Category */}
                  <span className="text-[11px] font-bold text-[#c49d68] block mb-1">
                    {p.categoryName}
                  </span>

                  {/* Title */}
                  <Link href={`/products/${p.slug}`} prefetch={true}>
                    <h3 className="text-sm sm:text-base font-bold text-[#0f281e] group-hover:text-[#c49d68] transition line-clamp-1 mb-2">
                      {p.name}
                    </h3>
                  </Link>

                  {/* Description */}
                  <p className="text-xs text-[#35453b] line-clamp-2 leading-relaxed mb-4">
                    {p.shortDescription}
                  </p>
                </div>

                {/* Price & Actions */}
                <div className="pt-4 border-t border-[#FAF8F5] flex items-center justify-between gap-2">
                  <div className="flex flex-col">
                    <span className="text-base sm:text-lg font-black text-[#0f281e]">
                      {formatPrice(p.price)}
                    </span>
                    {p.originalPrice && (
                      <span className="text-xs text-neutral-500 line-through">
                        {formatPrice(p.originalPrice)}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => handleAdd(p)}
                      className={`px-3.5 py-2 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                        isAdded
                          ? 'bg-emerald-700 text-white'
                          : 'bg-[#0f281e] hover:bg-[#1a3d2f] text-white shadow-xs'
                      }`}
                    >
                      {isAdded ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          <span>تمت</span>
                        </>
                      ) : (
                        <>
                          <ShoppingBag className="w-3.5 h-3.5 text-[#c49d68]" />
                          <span>أضف للسلة</span>
                        </>
                      )}
                    </button>

                    <Link
                      href={`/products/${p.slug}`}
                      className="px-2.5 py-2 rounded-xl border border-[#ebe6dd] hover:bg-[#FAF8F5] text-[11px] font-bold text-[#0f281e] transition"
                    >
                      تفاصيل
                    </Link>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
