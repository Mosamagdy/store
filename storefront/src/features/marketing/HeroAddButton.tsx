'use client';

import React from 'react';
import { useCart } from '@/providers/CartProvider';
import { useRealtimeCatalog } from '@/providers/RealtimeSyncProvider';
import { Product } from '@/types';
import { ArrowLeft, PhoneCall } from 'lucide-react';

interface HeroAddButtonProps {
  product: Product;
}

export function HeroAddButton({ product: initialProduct }: HeroAddButtonProps) {
  const { addItem } = useCart();
  const { getLiveProduct } = useRealtimeCatalog();
  const product = getLiveProduct(initialProduct);

  return (
    <div className="pt-2 flex flex-col sm:flex-row items-center gap-3">
      <button
        onClick={() => addItem(product, product.variants[0], 1)}
        className="w-full sm:w-auto px-8 py-3.5 rounded-full bg-[#0f281e] hover:bg-[#1a3d2f] text-white font-bold text-sm shadow-md transition-all text-center flex items-center justify-center gap-2 cursor-pointer"
      >
        <span>اكتشفي المجموعة</span>
        <ArrowLeft className="w-4 h-4" />
      </button>

      <a
        href="https://wa.me/201000000000?text=مرحباً،%20أريد%20استشارة%20صيدلانية%20مجانية"
        target="_blank"
        rel="noopener noreferrer"
        className="w-full sm:w-auto px-6 py-3.5 rounded-full bg-white hover:bg-[#f4efe6] text-[#0f281e] border border-[#ebe6dd] font-bold text-sm transition-all text-center flex items-center justify-center gap-2"
      >
        <PhoneCall className="w-4 h-4 text-[#c49d68]" />
        <span>استشارة مجانية</span>
      </a>
    </div>
  );
}
