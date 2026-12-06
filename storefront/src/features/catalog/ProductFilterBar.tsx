'use client';

import React from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowUpDown } from 'lucide-react';
import { Category } from '@/types';

interface ProductFilterBarProps {
  currentCategory?: string;
  currentSort?: string;
  categories?: Category[];
}

const DEFAULT_CATEGORY_TABS = [
  { id: 'all', label: 'جميع المنتجات' },
  { id: 'slimming', label: 'منتجات التخسيس' },
  { id: 'skincare', label: 'العناية بالبشرة' },
  { id: 'haircare', label: 'العناية بالشعر' },
  { id: 'bundles', label: 'باقات التوفير' },
];

const SORT_OPTIONS = [
  { id: 'popular', label: 'الأكثر طلباً ومبيعاً' },
  { id: 'price_asc', label: 'السعر: من الأقل للأعلى' },
  { id: 'price_desc', label: 'السعر: من الأعلى للأقل' },
  { id: 'rating', label: 'الأعلى تقييماً' },
];

export function ProductFilterBar({
  currentCategory = 'all',
  currentSort = 'popular',
  categories,
}: ProductFilterBarProps) {
  const router = useRouter();
  const searchParams = useSearchParams();

  const categoryTabs = categories && categories.length > 0
    ? [{ id: 'all', label: 'جميع المنتجات' }, ...categories.map((c) => ({ id: c.slug, label: c.name }))]
    : DEFAULT_CATEGORY_TABS;

  const handleCategoryChange = (categoryId: string) => {
    const params = new URLSearchParams(searchParams.toString());
    if (categoryId === 'all') {
      params.delete('category');
    } else {
      params.set('category', categoryId);
    }
    router.push(`/products?${params.toString()}`);
  };

  const handleSortChange = (sortId: string) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set('sortBy', sortId);
    router.push(`/products?${params.toString()}`);
  };

  return (
    <div className="bg-white p-4 rounded-2xl border border-[#e5ded3] shadow-xs mb-8 space-y-4">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        
        {/* Category Tabs (Scrollable on mobile) */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1 md:pb-0 scrollbar-none">
          {categoryTabs.map((tab) => {
            const isActive = currentCategory === tab.id || (!currentCategory && tab.id === 'all');
            return (
              <button
                key={tab.id}
                onClick={() => handleCategoryChange(tab.id)}
                className={`px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                  isActive
                    ? 'bg-[#13382c] text-white shadow-sm'
                    : 'bg-[#fbf9f5] hover:bg-[#f4efe6] text-[#596b60] border border-[#e5ded3]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Sort Dropdown */}
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-xs text-[#596b60] font-medium hidden sm:inline flex items-center gap-1">
            <ArrowUpDown className="w-3.5 h-3.5 text-[#c49d68]" />
            ترتيب حسب:
          </span>
          <select
            value={currentSort}
            onChange={(e) => handleSortChange(e.target.value)}
            className="px-3 py-2 rounded-xl text-xs font-bold bg-[#fbf9f5] border border-[#e5ded3] text-[#13382c] focus:outline-none focus:border-[#13382c] cursor-pointer"
          >
            {SORT_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

      </div>
    </div>
  );
}
