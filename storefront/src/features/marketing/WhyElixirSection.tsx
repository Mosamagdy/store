import React from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';

export function WhyElixirSection() {
  return (
    <section id="about" className="py-16 sm:py-24 bg-white border-b border-[#ebe6dd]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        
        {/* 
          Grid layout:
          - Mobile: col-12 (grid-cols-1)
          - Tablet / Desktop: lg:grid-cols-12
        */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-center">
          
          {/* Image Side (Col-12 on mobile, Col-5 on desktop) */}
          <div className="lg:col-span-5 flex justify-center">
            <div className="relative w-full max-w-md aspect-4/3 sm:aspect-square rounded-3xl overflow-hidden shadow-lg border border-[#ebe6dd]">
              <Image
                src="/luxury_beauty_and_wellness_botanic.webp"
                alt="فلسفة تصنيع مستحضرات إكسير الطبيعية - استخلاص صيدلاني بارد"
                fill
                loading="lazy"
                sizes="(max-width: 640px) 90vw, (max-width: 1024px) 50vw, 450px"
                className="object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/40 via-transparent to-transparent" />
              <div className="absolute bottom-4 right-4 left-4 p-3 rounded-xl bg-white/90 backdrop-blur-xs text-[#0f281e] text-xs font-bold flex items-center justify-between">
                <span>استخلاص صيدلاني بارد 100%</span>
                <span className="text-[#c49d68]">معتمد معملياً</span>
              </div>
            </div>
          </div>

          {/* Content Side (Col-12 on mobile, Col-7 on desktop) */}
          <div className="lg:col-span-7 space-y-6 text-right">
            
            <div className="space-y-2">
              <span className="text-xs font-bold text-[#c49d68]">فلسفتنا في التصنيع</span>
              <h2 className="text-2xl sm:text-3xl lg:text-4xl font-black text-[#0f281e] leading-tight">
                لماذا إكسير؟ العلم يلتقي بصدق المكونات
              </h2>
            </div>

            <p className="text-xs sm:text-sm text-[#4a5850] leading-relaxed">
              نؤمن بأن العناية الحقيقية تبدأ من احترام طبيعة جسمك وبشرتك. لذلك نعتمد في معاملنا على تقنيات الاستخلاص الصيدلاني البارد للحفاظ على كامل الفعالية البيولوجية للأعشاب والزيوت النقية بدون أي إضافات كيميائية خادعة.
            </p>

            {/* 
              3 Feature Cards:
              - Mobile: col-12 (grid-cols-1)
              - Tablet: col-6 (md:grid-cols-3)
              - Laptop/Desktop: 3 columns
            */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
              <div className="p-4 rounded-2xl bg-[#FAF8F5] border border-[#ebe6dd] space-y-1">
                <h3 className="text-xs sm:text-sm font-bold text-[#0f281e]">نقاء تام</h3>
                <p className="text-[11px] text-[#35453b] leading-normal">
                  بدون كبريتات، بارابين، أو عطور كيميائية ضارة.
                </p>
              </div>

              <div className="p-4 rounded-2xl bg-[#FAF8F5] border border-[#ebe6dd] space-y-1">
                <h3 className="text-xs sm:text-sm font-bold text-[#0f281e]">تركيز علاجي</h3>
                <p className="text-[11px] text-[#35453b] leading-normal">
                  نسب مواد فعالة مدروسة لتحقيق أسرع نتائج ملموسة.
                </p>
              </div>

              <div className="p-4 rounded-2xl bg-[#FAF8F5] border border-[#ebe6dd] space-y-1">
                <h3 className="text-xs sm:text-sm font-bold text-[#0f281e]">نتائج مستدامة</h3>
                <p className="text-[11px] text-[#35453b] leading-normal">
                  ترميم حقيقي للجسم والبشرة يدوم على المدى الطويل.
                </p>
              </div>
            </div>

            {/* Bottom Link */}
            <div className="pt-2">
              <Link
                href="/#standards"
                className="inline-flex items-center gap-2 text-xs font-bold text-[#0f281e] hover:text-[#c49d68] transition"
              >
                <span>تعرفي على معايير الجودة الصيدلانية لدينا</span>
                <ArrowLeft className="w-3.5 h-3.5" />
              </Link>
            </div>

          </div>

        </div>

      </div>
    </section>
  );
}
