import React from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';

export function DoctorStorySection() {
  return (
    <section id="story" className="py-16 sm:py-24 bg-white border-b border-[#ebe6dd]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        
        {/* Large Rounded Container matching the screenshot */}
        <div className="bg-[#FAF8F5] rounded-3xl border border-[#ebe6dd] p-6 sm:p-10 lg:p-12 shadow-sm">
          
          {/* 
            Grid Layout:
            - Mobile: col-12 (grid-cols-1)
            - Tablet / Desktop: lg:grid-cols-12 (7 cols text on right, 5 cols photo on left)
          */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
            
            {/* Right Side: Text & Quote */}
            <div className="lg:col-span-7 space-y-6 text-right">
              
              <div className="space-y-2">
                <span className="text-xs font-bold text-[#c49d68]">مؤسس إكسير</span>
                <h2 className="text-2xl sm:text-3xl lg:text-4xl font-black text-[#0f281e]">
                  بين العلم وشغف الابتكار
                </h2>
              </div>

              {/* Founder Quote */}
              <blockquote className="text-xs sm:text-sm text-[#2d3a32] leading-loose font-normal border-r-2 border-[#c49d68] pr-4">
                &ldquo;نحن لا نبيع مجرد منتجات تجميل، بل نصوغ حلولاً صيدلانية تعيد للجسم والبشرة توازنهما الطبيعي باستخدام أنقى ما جادت به الأرض وأحدث ما أثبته الطب المعملي الحديث.&rdquo;
              </blockquote>

              {/* Founder Meta */}
              <div className="pt-2">
                <div className="text-sm sm:text-base font-black text-[#0f281e]">
                  د. أحمد سمير
                </div>
                <div className="text-xs text-[#35453b]">
                  صيدلاني وباحث في علم النباتات الطبية والتركيبات العلاجية
                </div>
              </div>

              {/* Button */}
              <div className="pt-2">
                <Link
                  href="/#about"
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-full bg-[#0f281e] hover:bg-[#1a3d2f] text-white font-bold text-xs shadow-xs transition"
                >
                  <span>اقرأ قصة إكسير الكاملة</span>
                  <ArrowLeft className="w-3.5 h-3.5" />
                </Link>
              </div>

            </div>

            {/* Left Side: Photo */}
            <div className="lg:col-span-5 flex justify-center">
              <div className="relative w-full max-w-sm aspect-3/4 rounded-2xl overflow-hidden shadow-md border border-[#ebe6dd]">
                <Image
                  src="/portrait_of_a_distinguished_friendly_egyptian_pharmacist_and_cosmetic.webp"
                  alt="د. أحمد سمير - مؤسس معمل إكسير للتركيبات الصيدلانية الطبيعية"
                  fill
                  loading="lazy"
                  sizes="(max-width: 640px) 90vw, (max-width: 1024px) 50vw, 380px"
                  className="object-cover object-top"
                />
              </div>
            </div>

          </div>

        </div>

      </div>
    </section>
  );
}
