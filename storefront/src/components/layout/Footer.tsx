// Server Component — zero JavaScript sent to client, 100% pre-rendered HTML
import React from 'react';
import Link from 'next/link';
import { Sparkles, Phone, Mail } from 'lucide-react';

export function Footer() {
  return (
    <footer id="contact" className="bg-[#091a13] text-[#f4efe6] border-t border-[#143629]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 lg:py-16">
        
        {/* 
          Responsive Grid:
          - Mobile: col-12 (grid-cols-1)
          - Tablet: col-6 (md:grid-cols-2)
          - Desktop: 4 columns (lg:grid-cols-4)
        */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-10">
          
          {/* Brand Info */}
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <div className="w-9 h-9 rounded-xl bg-[#c49d68] flex items-center justify-center text-[#091a13]">
                <Sparkles className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-xl font-black text-white">إكسير</h3>
                <p className="text-[10px] text-[#c49d68] font-bold tracking-widest">صيدلانيات الطبيعة</p>
              </div>
            </div>
            <p className="text-xs text-[#f4efe6]/70 leading-relaxed">
              معمل متخصص في صياغة تركيبات علاجية نقية تجمع بين حكمة الطبيعة وأحدث تقنيات الاستخلاص الصيدلاني المعتمد.
            </p>
            <div className="text-[11px] text-[#c49d68] font-semibold">
              سجل تجاري وصيدلاني معتمد 100%
            </div>
          </div>

          {/* Quick Links */}
          <div className="space-y-3">
            <h4 className="text-xs sm:text-sm font-bold text-white border-r-2 border-[#c49d68] pr-2.5">
              روابط سريعة
            </h4>
            <ul className="space-y-2 text-xs text-[#f4efe6]/80">
              <li>
                <Link href="/" className="hover:text-[#c49d68] transition">
                  الرئيسية
                </Link>
              </li>
              <li>
                <Link href="/#collection" className="hover:text-[#c49d68] transition">
                  مجموعتنا التأسيسية
                </Link>
              </li>
              <li>
                <Link href="/#about" className="hover:text-[#c49d68] transition">
                  فلسفتنا في التصنيع
                </Link>
              </li>
              <li>
                <Link href="/#reviews" className="hover:text-[#c49d68] transition">
                  تجارب العملاء الموثقة
                </Link>
              </li>
              <li>
                <Link href="/blog" className="hover:text-[#c49d68] transition">
                  المدونة والإرشادات الطبية
                </Link>
              </li>
            </ul>
          </div>

          {/* Customer Care & Policies */}
          <div className="space-y-3">
            <h4 className="text-xs sm:text-sm font-bold text-white border-r-2 border-[#c49d68] pr-2.5">
              خدمة العملاء والضمان
            </h4>
            <ul className="space-y-2 text-xs text-[#f4efe6]/80">
              <li>
                <Link href="/#faq" className="hover:text-[#c49d68] transition">
                  الأسئلة الأكثر شيوعاً
                </Link>
              </li>
              <li>
                <span className="text-[#f4efe6]/60">
                  ضمان استرجاع أو استبدال 14 يوماً
                </span>
              </li>
              <li>
                <span className="text-[#f4efe6]/60">
                  فحص الشحنة قبل السداد
                </span>
              </li>
              <li>
                <span className="text-[#f4efe6]/60">
                  الشروط والأحكام وسياسة الخصوصية
                </span>
              </li>
            </ul>
          </div>

          {/* Newsletter & Contact */}
          <div className="space-y-4">
            <h4 className="text-xs sm:text-sm font-bold text-white border-r-2 border-[#c49d68] pr-2.5">
              النشرة والتواصل
            </h4>
            <p className="text-xs text-[#f4efe6]/70 leading-relaxed">
              اشتركي للحصول على نصائح صيدلانية دورية وكود خصم 20% حصري:
            </p>
            <form className="flex items-center gap-1.5" action="#">
              <input
                type="tel"
                placeholder="رقم الواتساب..."
                className="w-full px-3 py-2 text-xs bg-white/10 border border-white/15 rounded-lg text-white placeholder-white/40 focus:outline-none focus:border-[#c49d68]"
              />
              <button
                type="submit"
                className="px-3.5 py-2 bg-[#c49d68] hover:bg-[#b08852] text-[#091a13] font-bold text-xs rounded-lg transition shrink-0 cursor-pointer"
              >
                اشتراك
              </button>
            </form>

            <div className="pt-1 space-y-1 text-xs text-[#f4efe6]/70">
              <div className="flex items-center gap-2">
                <Phone className="w-3.5 h-3.5 text-[#c49d68]" />
                <span dir="ltr">+20 100 000 0000</span>
              </div>
              <div className="flex items-center gap-2">
                <Mail className="w-3.5 h-3.5 text-[#c49d68]" />
                <span>care@elixir-labs.com</span>
              </div>
            </div>
          </div>

        </div>

        {/* Bottom Bar */}
        <div className="mt-12 pt-8 border-t border-white/10 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#f4efe6]/60">
          <p>© 2026 إكسير (Elixir). جميع الحقوق محفوظة.</p>
          <div className="flex items-center gap-3">
            <span className="text-[11px]">طرق الدفع:</span>
            <div className="flex items-center gap-2 text-white">
              <span className="px-2 py-0.5 bg-white/10 rounded text-[10px] font-bold">الدفع عند الاستلام</span>
              <span className="px-2 py-0.5 bg-white/10 rounded text-[10px] font-bold">Visa</span>
              <span className="px-2 py-0.5 bg-white/10 rounded text-[10px] font-bold">Mastercard</span>
              <span className="px-2 py-0.5 bg-white/10 rounded text-[10px] font-bold">ميزة Meeza</span>
            </div>
          </div>
        </div>

      </div>
    </footer>
  );
}
