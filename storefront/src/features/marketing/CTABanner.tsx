import React from 'react';
import Link from 'next/link';
import { PhoneCall, ArrowLeft } from 'lucide-react';

export function CTABanner() {
  return (
    <section className="py-14 sm:py-20 bg-white">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        
        <div className="rounded-3xl bg-gradient-to-br from-[#0f281e] via-[#143629] to-[#091a13] text-white p-8 sm:p-12 lg:p-16 border border-[#c49d68]/30 shadow-2xl text-center space-y-6 relative overflow-hidden">
          
          <div className="max-w-3xl mx-auto space-y-4 relative z-10">
            <span className="text-xs font-bold text-[#c49d68] tracking-wider block">
              ابدأ اليوم
            </span>

            <h2 className="text-2xl sm:text-3xl lg:text-4xl font-black text-white leading-tight">
              جاهز لاكتشاف تركيبة صُنعت خصيصاً لتلائم صحتك؟
            </h2>

            <p className="text-xs sm:text-sm text-white/80 max-w-xl mx-auto leading-relaxed">
              ابدأ اليوم مع مجموعة إكسير التأسيسية واستمتع بخصم 20% وشحن مجاني لجميع المحافظات مع استشارة صيدلانية ومتابعة مجانية.
            </p>

            {/* CTAs */}
            <div className="pt-4 flex flex-col sm:flex-row items-center justify-center gap-4">
              <Link
                href="/#collection"
                className="w-full sm:w-auto px-8 py-3.5 rounded-full bg-[#c49d68] hover:bg-[#b08852] text-[#0f281e] font-black text-xs sm:text-sm shadow-lg transition flex items-center justify-center gap-2"
              >
                <span>اطلب المجموعة الآن</span>
                <ArrowLeft className="w-4 h-4" />
              </Link>

              <a
                href="https://wa.me/201000000000?text=مرحباً،%20أريد%20استشارة%20صيدلانية%20بخصوص%20تركيبات%20إكسير"
                target="_blank"
                rel="noopener noreferrer"
                className="w-full sm:w-auto px-6 py-3.5 rounded-full border border-white/20 hover:bg-white/10 text-white font-bold text-xs sm:text-sm transition flex items-center justify-center gap-2"
              >
                <PhoneCall className="w-4 h-4 text-[#c49d68]" />
                <span>تحدث مع صيدلاني عبر واتساب</span>
              </a>
            </div>

          </div>

        </div>

      </div>
    </section>
  );
}
