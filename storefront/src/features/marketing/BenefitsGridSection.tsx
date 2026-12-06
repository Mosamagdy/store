import React from 'react';
import { 
  FlaskConical, 
  ShieldCheck, 
  PhoneCall, 
  Sparkles, 
  Feather, 
  Users 
} from 'lucide-react';

const BENEFITS = [
  {
    icon: <FlaskConical className="w-5 h-5 text-[#1C5940]" />,
    title: 'تركيبات مثبتة معملياً',
    desc: 'أبحاث سريرية معتمدة تؤكد النتائج الملموسة خلال 14 يوماً من الاستخدام المنتظم.',
  },
  {
    icon: <ShieldCheck className="w-5 h-5 text-[#1C5940]" />,
    title: 'فحص دقيق للجودة',
    desc: 'كل تشغيلة يتم فحصها مخبرياً للتأكد التام من خلوها من أي ملوثات أو معادن ثقيلة.',
  },
  {
    icon: <PhoneCall className="w-5 h-5 text-[#1C5940]" />,
    title: 'استشارات صيدلانية مجانية',
    desc: 'فريق طبي متخصص يتابع معكِ قبل وأثناء وبعد الاستخدام عبر الواتساب للإجابة عن أسئلتكِ.',
  },
  {
    icon: <Sparkles className="w-5 h-5 text-[#1C5940]" />,
    title: 'حلول شاملة ومخصصة',
    desc: 'منتجات مصممة لتعمل معاً بتناغم لتعزيز النتائج بأسرع وقت وأعلى درجات الأمان.',
  },
  {
    icon: <Feather className="w-5 h-5 text-[#1C5940]" />,
    title: 'غير مسببة للحساسية',
    desc: 'تركيبات لطيفة خالية تماماً من العطور الكيميائية والزيوت المعدنية والسيليكون.',
  },
  {
    icon: <Users className="w-5 h-5 text-[#1C5940]" />,
    title: 'تجارب عملاء موثقة',
    desc: 'أكثر من 95% من عملائنا يلاحظون فرقاً حقيقياً ويكررون الشراء ويوصون بها لغيرهم.',
  },
];

export function BenefitsGridSection() {
  return (
    <section id="standards" className="py-16 sm:py-24 bg-white border-b border-[#ebe6dd]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
        
        {/* Section Header */}
        <div className="text-center max-w-2xl mx-auto space-y-2">
          <span className="text-xs font-bold text-[#c49d68]">معاييرنا</span>
          <h2 className="text-2xl sm:text-3xl lg:text-4xl font-black text-[#0f281e]">
            لماذا تختار إكسير؟
          </h2>
          <p className="text-xs sm:text-sm text-[#596b60]">
            معايير صيدلانية صارمة تضمن لك أعلى مستويات الأمان والفاعلية في كل نقطة
          </p>
        </div>

        {/* 
          Responsive Grid:
          - Mobile: col-12 (grid-cols-1)
          - Tablet: col-6 (md:grid-cols-2)
          - Laptop/Desktop: 3 columns (lg:grid-cols-3) matching the screenshot!
        */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {BENEFITS.map((b, idx) => (
            <div
              key={idx}
              className="p-6 rounded-3xl bg-[#FAF8F5] border border-[#ebe6dd] hover:border-[#c49d68] transition-all space-y-3"
            >
              <div className="w-10 h-10 rounded-full bg-[#E8F3EE] border border-[#CDE5DA] flex items-center justify-center">
                {b.icon}
              </div>

              <div className="space-y-1">
                <h3 className="text-sm sm:text-base font-bold text-[#0f281e]">
                  {b.title}
                </h3>
                <p className="text-xs text-[#596b60] leading-relaxed">
                  {b.desc}
                </p>
              </div>
            </div>
          ))}
        </div>

      </div>
    </section>
  );
}
