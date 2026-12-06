import React from 'react';

const STEPS = [
  {
    num: '01',
    title: 'استخلاص نقي',
    desc: 'اختيار أرقى الخلاصات العشبية من مزارع عضوية معتمدة.',
  },
  {
    num: '02',
    title: 'دمج دقيق',
    desc: 'معايرة صيدلانية دقيقة للنسب الفعالة داخل معاملنا.',
  },
  {
    num: '03',
    title: 'اختبار الفعالية',
    desc: 'اختبارات أمان سريرية صارمة لضمان ثبات التركيبة.',
  },
  {
    num: '04',
    title: 'تعبئة معقمة',
    desc: 'عبوات زجاجية معتمة خاصة لحفظ المواد الفعالة من الضوء.',
  },
  {
    num: '05',
    title: 'ضمان الجودة',
    desc: 'متابعة طبية مستمرة بعد الاستلام لضمان رضاكِ التام.',
  },
];

export function FormulaJourneySection() {
  return (
    <section className="py-16 sm:py-24 bg-[#FAF8F5] border-b border-[#ebe6dd]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
        
        {/* Section Header */}
        <div className="text-center max-w-2xl mx-auto space-y-2">
          <span className="text-xs font-bold text-[#c49d68]">دقة التصنيع</span>
          <h2 className="text-2xl sm:text-3xl lg:text-4xl font-black text-[#0f281e]">
            رحلة التركيبة: من النواة إلى العبوة
          </h2>
          <p className="text-xs sm:text-sm text-[#596b60]">
            كيف نضمن وصول أفضل جودة صيدلانية ممكنة إليكِ في كل تفصيلة
          </p>
        </div>

        {/* 
          Responsive Grid:
          - Mobile: col-12 (grid-cols-1)
          - Tablet: col-6 (md:grid-cols-2 or md:grid-cols-3)
          - Laptop/Desktop: 5 columns (lg:grid-cols-5) matching the screenshot!
        */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4 sm:gap-6">
          {STEPS.map((s) => (
            <div
              key={s.num}
              className="p-5 rounded-3xl bg-white border border-[#ebe6dd] shadow-xs hover:shadow-md transition-all space-y-2"
            >
              <span className="text-xl sm:text-2xl font-black text-[#c49d68] block">
                {s.num}
              </span>
              <h3 className="text-xs sm:text-sm font-bold text-[#0f281e]">
                {s.title}
              </h3>
              <p className="text-[11px] text-[#596b60] leading-relaxed">
                {s.desc}
              </p>
            </div>
          ))}
        </div>

      </div>
    </section>
  );
}
