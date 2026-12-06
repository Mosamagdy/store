'use client';

import React from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { Product } from '@/types';
import { useCart } from '@/providers/CartProvider';
import { useRealtimeCatalog } from '@/providers/RealtimeSyncProvider';
import { formatPrice } from '@/lib/utils';
import { Star, ShoppingBag, Check, Sparkles } from 'lucide-react';

interface ProductCardProps {
  product: Product;
  priority?: boolean;
}

export function ProductCard({ product: initialProduct, priority = false }: ProductCardProps) {
  const { addItem } = useCart();
  const { getLiveProduct } = useRealtimeCatalog();
  const product = getLiveProduct(initialProduct);
  const [isAdded, setIsAdded] = React.useState(false);

  const handleQuickAdd = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    addItem(product, product.variants[0], 1);
    setIsAdded(true);
    setTimeout(() => setIsAdded(false), 1800);
  };

  const fallbackSrc = '/luxury_minimalist_amber_and_frosted_glass_pump_bottle_cosmetic_skincare_facial.webp';
  const preferredSrc =
    product.thumbnail || (Array.isArray(product.images) && product.images[0]) || fallbackSrc;
  const [imageSrc, setImageSrc] = React.useState(preferredSrc);
  const [trackedSrc, setTrackedSrc] = React.useState(preferredSrc);
  // Adjust image when the live product payload changes (no effect → no cascading render lint).
  if (preferredSrc !== trackedSrc) {
    setTrackedSrc(preferredSrc);
    setImageSrc(preferredSrc);
  }

  return (
    <div className="group flex flex-col bg-white rounded-2xl border border-[#e5ded3] hover:border-[#c49d68] hover:shadow-xl transition-all duration-300 overflow-hidden relative">
      
      {/* Top Badges */}
      <div className="absolute top-3 right-3 z-10 flex flex-col gap-1.5 items-start">
        {product.badge && (
          <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-[#13382c] text-white shadow-sm">
            {product.badge}
          </span>
        )}
        {product.discountPercentage && product.discountPercentage > 0 && (
          <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-[#c49d68] text-white shadow-sm">
            خصم {product.discountPercentage}%
          </span>
        )}
      </div>

      {/* Product Image */}
      <Link 
        href={`/products/${product.slug}`}
        prefetch={true}
        className="relative w-full aspect-square bg-[#fbf9f5] overflow-hidden block"
      >
        <Image
          src={imageSrc}
          alt={product.name}
          fill
          sizes="(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 33vw"
          priority={priority}
          onError={() => setImageSrc(fallbackSrc)}
          className="object-cover object-center group-hover:scale-105 transition-transform duration-500 ease-out"
        />
        {product.isNatural && (
          <span className="absolute bottom-2.5 left-2.5 px-2 py-0.5 rounded-md bg-white/90 backdrop-blur-xs text-[#13382c] text-[10px] font-semibold flex items-center gap-1">
            <Sparkles className="w-3 h-3 text-[#c49d68]" />
            طبيعي 100%
          </span>
        )}
      </Link>

      {/* Card Details */}
      <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between">
        <div className="space-y-2">
          
          {/* Category & Rating */}
          <div className="flex items-center justify-between text-xs">
            <span className="text-[#c49d68] font-bold text-[11px]">
              {product.categoryName}
            </span>
            <div className="flex items-center gap-1 text-amber-500 font-bold text-xs">
              <Star className="w-3.5 h-3.5 fill-current" />
              <span>{product.rating}</span>
              <span className="text-neutral-400 text-[10px]">({product.reviewCount})</span>
            </div>
          </div>

          {/* Product Name */}
          <Link href={`/products/${product.slug}`} prefetch={true} className="block group-hover:text-[#13382c]">
            <h3 className="text-sm sm:text-base font-bold text-[#1a241f] line-clamp-1 transition-colors">
              {product.name}
            </h3>
          </Link>

          {/* Subtitle / Short Description */}
          <p className="text-xs text-[#596b60] line-clamp-2 leading-relaxed">
            {product.subName || product.shortDescription}
          </p>

        </div>

        {/* Pricing and Action */}
        <div className="pt-4 mt-3 border-t border-[#f4efe6] flex items-center justify-between gap-2">
          <div className="flex flex-col">
            <div className="flex items-baseline gap-1.5">
              <span className="text-base sm:text-lg font-black text-[#13382c]">
                {formatPrice(product.price)}
              </span>
            </div>
            {product.originalPrice && product.originalPrice > product.price && (
              <span className="text-xs text-neutral-400 line-through">
                {formatPrice(product.originalPrice)}
              </span>
            )}
          </div>

          <button
            onClick={handleQuickAdd}
            className={`px-3.5 py-2 sm:px-4 sm:py-2.5 rounded-xl font-bold text-xs flex items-center gap-1.5 transition-all duration-300 shadow-sm ${
              isAdded
                ? 'bg-emerald-600 text-white'
                : 'bg-[#13382c] hover:bg-[#1c4e3e] text-white hover:shadow-md'
            }`}
            aria-label={`إضافة ${product.name} للسلة`}
          >
            {isAdded ? (
              <>
                <Check className="w-3.5 h-3.5" />
                <span>تمت الإضافة</span>
              </>
            ) : (
              <>
                <ShoppingBag className="w-3.5 h-3.5 text-[#c49d68]" />
                <span>أضف للسلة</span>
              </>
            )}
          </button>
        </div>

      </div>

    </div>
  );
}
