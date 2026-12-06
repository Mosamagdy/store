import React from 'react';
import { CustomerReview } from '@/types';
import { Star, ShieldCheck, HeartHandshake } from 'lucide-react';

interface TestimonialsSectionProps {
  reviews: CustomerReview[];
}

export function TestimonialsSection({ reviews }: TestimonialsSectionProps) {
  return (
    <section className="py-16 sm:py-24 bg-[#fbf9f5]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        
        {/* Section Header */}
        <div className="text-center max-w-2xl mx-auto space-y-3 mb-12">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#13382c]/10 text-[#13382c] text-xs font-bold">
            <HeartHandshake className="w-4 h-4 text-[#c49d68]" />
            <span>قصص نجاح حقيقية</span>
          </div>
          <h2 className="text-2xl sm:text-3xl lg:text-4xl font-black text-[#13382c]">
            تجارب عميلاتنا الموثقة ونتائجهن المبهرة
          </h2>
          <p className="text-xs sm:text-sm text-[#596b60]">
            أكثر من 35,000 عميلة وثقن في تركيباتنا الطبية للوصول للوزن المثالي والبشرة النضرة
          </p>
        </div>

        {/* 
          Responsive Grid adhering strictly to user requirement:
          - Mobile: col-12 (grid-cols-1)
          - Tablet: col-6 (md:grid-cols-2)
          - Laptop/Desktop: lg:grid-cols-4
        */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
          {reviews.map((rev) => (
            <div
              key={rev.id}
              className="flex flex-col justify-between p-5 rounded-2xl bg-white border border-[#e5ded3] shadow-sm hover:shadow-md transition-all relative"
            >
              <div className="space-y-3">
                {/* Header: Stars & Timeline */}
                <div className="flex items-center justify-between">
                  <div className="flex text-amber-400">
                    {[...Array(rev.rating)].map((_, i) => (
                      <Star key={i} className="w-4 h-4 fill-current" />
                    ))}
                  </div>
                  {rev.resultsTimeline && (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-[#eef5f1] text-[#13382c]">
                      {rev.resultsTimeline}
                    </span>
                  )}
                </div>

                {/* Review Title & Content */}
                <h4 className="text-sm font-bold text-[#13382c]">
                  &ldquo;{rev.title}&rdquo;
                </h4>
                <p className="text-xs text-[#596b60] leading-relaxed">
                  {rev.comment}
                </p>
              </div>

              {/* Author & Verification */}
              <div className="pt-4 mt-4 border-t border-[#f4efe6] flex items-center justify-between">
                <div>
                  <div className="text-xs font-bold text-[#1a241f]">
                    {rev.authorName}
                  </div>
                  {rev.authorCity && (
                    <div className="text-[10px] text-neutral-400">
                      {rev.authorCity}
                    </div>
                  )}
                </div>

                {rev.isVerifiedPurchase && (
                  <div className="flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full">
                    <ShieldCheck className="w-3 h-3 text-emerald-600" />
                    <span>مشتري موثق</span>
                  </div>
                )}
              </div>

            </div>
          ))}
        </div>

      </div>
    </section>
  );
}
