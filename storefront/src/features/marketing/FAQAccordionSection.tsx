'use client';

// Client Component — accordion toggle only
// JSON-LD schema is handled in page.tsx (Server Component) using FAQ_ITEMS_DATA
import React, { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { FAQ_ITEMS_DATA } from './faq-data';

export function FAQAccordionSection() {
  const [openIndex, setOpenIndex] = useState<number | null>(0);

  return (
    <section id="faq" className="py-16 sm:py-24 bg-white border-b border-[#ebe6dd]">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
        
        {/* Section Header */}
        <div className="text-center space-y-2">
          <span className="text-xs font-bold text-[#c49d68]">إرشادات</span>
          <h2 className="text-2xl sm:text-3xl lg:text-4xl font-black text-[#0f281e]">
            الأسئلة الأكثر شيوعاً
          </h2>
          <p className="text-xs sm:text-sm text-[#596b60]">
            إجابات واضحة وشفافة عن تركيباتنا، الشحن، وطريقة الاستخدام
          </p>
        </div>

        {/* Accordion */}
        <div className="space-y-3">
          {FAQ_ITEMS_DATA.map((faq, idx) => {
            const isOpen = openIndex === idx;
            return (
              <div
                key={idx}
                className="rounded-2xl border border-[#ebe6dd] bg-[#FAF8F5] overflow-hidden"
              >
                <button
                  onClick={() => setOpenIndex((prev) => (prev === idx ? null : idx))}
                  className="w-full p-4 sm:p-5 text-right flex items-center justify-between gap-4 font-bold text-xs sm:text-sm text-[#0f281e] hover:bg-[#f4efe6] transition cursor-pointer"
                  aria-expanded={isOpen}
                  aria-controls={`faq-answer-${idx}`}
                >
                  <span>{faq.q}</span>
                  <ChevronDown
                    className={`w-4 h-4 text-[#c49d68] shrink-0 transition-transform duration-300 ${
                      isOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {isOpen && (
                  <div
                    id={`faq-answer-${idx}`}
                    className="px-4 pb-5 sm:px-5 sm:pb-6 text-xs text-[#596b60] leading-relaxed border-t border-[#ebe6dd]/60 pt-3"
                  >
                    {faq.a}
                  </div>
                )}
              </div>
            );
          })}
        </div>

      </div>
    </section>
  );
}
