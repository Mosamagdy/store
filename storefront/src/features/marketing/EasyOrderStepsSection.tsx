import React from 'react';
import { ShoppingBag, FileText, Truck, ShieldCheck } from 'lucide-react';

const ORDER_STEPS = [
  {
    icon: <ShoppingBag className="w-5 h-5 text-[#0f281e]" />,
    num: '01',
    title: 'اختيار المنتجات',
    desc: 'تصفحي تركيباتنا المختارة واختاري ما يناسب احتياجكِ.',
  },
  {
    icon: <FileText className="w-5 h-5 text-[#0f281e]" />,
    num: '02',
    title: 'تسجيل سريع',
    desc: 'اسمك ورقم هاتفك وعنوانك فقط بدون أي إجراءات معقدة.',
  },
  {
    icon: <Truck className="w-5 h-5 text-[#0f281e]" />,
    num: '03',
    title: 'شحن فوري',
    desc: 'تصلكِ الشحنة لباب منزلك خلال 24 إلى 48 ساعة.',
  },
  {
    icon: <ShieldCheck className="w-5 h-5 text-[#0f281e]" />,
    num: '04',
    title: 'فحص ثم دفع',
    desc: 'عايني المنتجات وتأكدي من الجودة التامة قبل السداد.',
  },
];

export function EasyOrderStepsSection() {
  return (
    <section className="py-16 sm:py-24 bg-white border-b border-[#ebe6dd]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
        
        {/* Section Header */}
        <div className="text-center max-w-2xl mx-auto space-y-2">
          <span className="text-xs font-bold text-[#c49d68]">خدماتنا</span>
          <h2 className="text-2xl sm:text-3xl lg:text-4xl font-black text-[#0f281e]">
            رحلة طلب سهلة وسريعة
          </h2>
          <p className="text-xs sm:text-sm text-[#596b60]">
            من المتجر إلى باب منزلك في خطوات بسيطة وموثوقة
          </p>
        </div>

        {/* 
          Responsive Grid:
          - Mobile: col-12 (grid-cols-1)
          - Tablet: col-6 (md:grid-cols-2)
          - Laptop/Desktop: 4 columns (lg:grid-cols-4) matching the screenshot!
        */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
          {ORDER_STEPS.map((step) => (
            <div
              key={step.num}
              className="p-6 rounded-3xl bg-[#FAF8F5] border border-[#ebe6dd] hover:border-[#c49d68] transition-all space-y-3"
            >
              <div className="flex items-center justify-between">
                <div className="w-10 h-10 rounded-xl bg-white border border-[#ebe6dd] flex items-center justify-center shadow-xs">
                  {step.icon}
                </div>
                <span className="text-lg font-black text-[#c49d68]">
                  {step.num}
                </span>
              </div>

              <div className="space-y-1">
                <h3 className="text-sm sm:text-base font-bold text-[#0f281e]">
                  {step.title}
                </h3>
                <p className="text-xs text-[#596b60] leading-relaxed">
                  {step.desc}
                </p>
              </div>
            </div>
          ))}
        </div>

        {/* Bottom Sub-Bar */}
        <div className="text-center pt-2">
          <p className="text-xs font-bold text-[#4a5850]">
            توصيل لكافة المحافظات • دفع عند الاستلام مع المعاينة • استرجاع مجاني 14 يوماً
          </p>
        </div>

      </div>
    </section>
  );
}
