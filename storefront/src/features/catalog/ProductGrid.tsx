'use client';

import React from 'react';
import { Product } from '@/types';
import { ProductCard } from './ProductCard';
import { useRealtimeCatalog } from '@/providers/RealtimeSyncProvider';

interface ProductGridProps {
  products: Product[];
  columns?: 3 | 4;
}

export function ProductGrid({ products: initialProducts, columns = 3 }: ProductGridProps) {
  const { getLiveProductsList } = useRealtimeCatalog();
  const products = getLiveProductsList(initialProducts);

  if (products.length === 0) {
    return (
      <div className="text-center py-12 px-4 rounded-2xl bg-white border border-[#e5ded3] text-[#596b60]">
        <p className="text-base font-bold text-[#13382c]">لا توجد منتجات تطابق بحثك حالياً</p>
        <p className="text-xs mt-1">جرّب تغيير خيارات الفلترة أو تفقد باقي الأقسام.</p>
      </div>
    );
  }

  // Responsive Grid adhering strictly to user requirement:
  // Mobile: col-12 (grid-cols-1)
  // Tablet: col-6 (md:grid-cols-2)
  // Laptop/Desktop: lg:grid-cols-3 or xl:grid-cols-4
  const gridColsClass = columns === 4 
    ? 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6'
    : 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6';

  return (
    <div className={gridColsClass}>
      {products.map((product, idx) => (
        <ProductCard 
          key={product.id} 
          product={product} 
          priority={idx < 2}
        />
      ))}
    </div>
  );
}
