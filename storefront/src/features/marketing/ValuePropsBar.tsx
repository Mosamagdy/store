import React from 'react';
import { Leaf, ShieldCheck, Truck, Banknote } from 'lucide-react';

const PROPS = [
  {
    icon: <Leaf className="w-5 h-5 text-[#0f281e]" />,
    title: 'مكونات نقية 100%',
    desc: 'مستخلصة بأعلى معايير النقاء المعملي',
  },
  {
    icon: <ShieldCheck className="w-5 h-5 text-[#0f281e]" />,
    title: 'مصرح بها رسمياً',
    desc: 'خاضعة لرقابة معملية وفحص دقيق',
  },
  {
    icon: <Truck className="w-5 h-5 text-[#0f281e]" />,
    title: 'شحن مجاني سريع',
    desc: 'توصيل لباب منزلك في 24 - 48 ساعة',
  },
  {
    icon: <Banknote className="w-5 h-5 text-[#0f281e]" />,
    title: 'دفع عند الاستلام',
    desc: 'معاينة المنتجات والتأكد قبل السداد',
  },
];

export function ValuePropsBar() {
  return (
    <section className="bg-white border-b border-[#ebe6dd] py-6 sm:py-8">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* 
          Responsive Grid:
          - Mobile: col-12 (grid-cols-1)
          - Tablet: col-6 (md:grid-cols-2)
          - Laptop/Desktop: lg:grid-cols-4
        */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
          {PROPS.map((p, idx) => (
            <div
              key={idx}
              className="flex items-center gap-3.5 p-4 rounded-2xl bg-[#FAF8F5] border border-[#ebe6dd] shadow-xs"
            >
              <div className="w-10 h-10 rounded-xl bg-white border border-[#ebe6dd] flex items-center justify-center shrink-0 shadow-xs">
                {p.icon}
              </div>
              <div className="space-y-0.5">
                <h3 className="text-xs sm:text-sm font-bold text-[#0f281e]">{p.title}</h3>
                <p className="text-[11px] text-[#35453b] leading-tight">{p.desc}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
