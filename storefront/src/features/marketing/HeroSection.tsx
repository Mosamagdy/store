// Server Component — no 'use client' — rendered on server, zero JS sent for static markup
import React from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { Product } from '@/types';
import { Star } from 'lucide-react';
import { HeroAddButton } from './HeroAddButton';

interface HeroSectionProps {
  featuredProduct: Product;
}

export function HeroSection({ featuredProduct }: HeroSectionProps) {
  const heroSrc =
    featuredProduct.thumbnail ||
    featuredProduct.images?.[0] ||
    '/luxury_minimalist_amber_and_frosted_glass_pump_bottle_cosmetic_skincare_facial.webp';
  // Local public assets: skip /_next/image so LCP is a single static webp (no optimizer delay).
  const isLocalStatic = typeof heroSrc === 'string' && heroSrc.startsWith('/') && !heroSrc.startsWith('//');

  return (
    <section className="relative bg-[#FAF8F5] pt-8 pb-12 lg:py-20 border-b border-[#ebe6dd] overflow-hidden">
      {isLocalStatic ? (
        <link rel="preload" as="image" href={heroSrc} type="image/webp" fetchPriority="high" />
      ) : null}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-14 items-center">
          {/* LCP image first in DOM so mobile paints it above the fold (order restores RTL desktop). */}
          <div className="order-1 lg:order-2 lg:col-span-5 flex justify-center">
            <div className="w-full max-w-md bg-white rounded-3xl p-3 sm:p-5 shadow-xl border border-[#ebe6dd] relative group">
              <div className="absolute top-7 right-7 z-10 px-3 py-1 rounded-full bg-[#0f281e] text-white text-xs font-bold shadow-md">
                الأكثر طلباً
              </div>

              <Link
                href={`/products/${featuredProduct.slug}`}
                className="relative w-full aspect-[5/2] sm:aspect-4/3 max-h-36 sm:max-h-none rounded-2xl overflow-hidden bg-[#FAF8F5] border border-[#ebe6dd] block"
                aria-label={`عرض تفاصيل ${featuredProduct.name}`}
              >
                {isLocalStatic ? (
                  // eslint-disable-next-line @next/next/no-img-element -- intentional static LCP path
                  <img
                    src={heroSrc}
                    alt={featuredProduct.name}
                    width={720}
                    height={540}
                    fetchPriority="high"
                    decoding="async"
                    className="absolute inset-0 h-full w-full object-cover object-center group-hover:scale-105 transition-transform duration-500"
                  />
                ) : (
                  <Image
                    src={heroSrc}
                    alt={featuredProduct.name}
                    fill
                    sizes="(max-width: 640px) 85vw, (max-width: 1024px) 45vw, 420px"
                    priority
                    fetchPriority="high"
                    quality={70}
                    className="object-cover object-center group-hover:scale-105 transition-transform duration-500"
                  />
                )}
              </Link>

              <div className="pt-4 flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-bold text-[#0f281e] line-clamp-1">
                    {featuredProduct.name}
                  </h2>
                  <p className="text-xs text-[#35453b]">
                    {featuredProduct.subName || featuredProduct.shortDescription || 'مستخلص عشبي حراري نقي 100%'}
                  </p>
                </div>
                <Link
                  href={`/products/${featuredProduct.slug}`}
                  className="px-4 py-2 rounded-xl bg-[#0f281e] hover:bg-[#1a3d2f] text-white text-xs font-bold transition shadow-xs"
                >
                  اعرف أكثر
                </Link>
              </div>
            </div>
          </div>

          <div className="order-2 lg:order-1 lg:col-span-7 space-y-6 text-right">
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#E8F3EE] text-[#1C5940] text-xs font-bold border border-[#CDE5DA]">
              <span>تركيبات طبية مثبتة سريرياً</span>
            </div>

            <h1 className="text-3xl sm:text-4xl lg:text-5xl font-black text-[#0f281e] tracking-tight leading-[1.3]">
              تركيبات صيدلانية صُنعت بعناية فائقة لتناغم صحتك وجمالك اليومي
            </h1>

            <p className="text-sm sm:text-base text-[#35453b] leading-relaxed max-w-2xl font-normal">
              نجمع بين حكمة الطبيعة وأحدث ما توصل إليه العلم الصيدلاني لنقدم لك مستحضرات نقية وفعالة وخالية تماماً من المواد الكيميائية الضارة.
            </p>

            <HeroAddButton product={featuredProduct} />

            <div className="pt-4 flex items-center gap-3 text-xs text-[#35453b]">
              <div className="flex text-amber-500" role="img" aria-label="تقييم 4.9 من 5">
                {[...Array(5)].map((_, i) => (
                  <Star key={i} className="w-4 h-4 fill-current" />
                ))}
              </div>
              <span className="font-extrabold text-[#0f281e]">4.9/5</span>
              <span>بناءً على أكثر من 12,000 تقييم معتمد</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
