import React from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';

export default function NotFound() {
  return (
    <div className="min-h-[70vh] flex items-center justify-center py-20 px-4 bg-[#fbf9f5]">
      <div className="max-w-md mx-auto text-center space-y-6">
        <div className="w-20 h-20 rounded-3xl bg-[#f4efe6] text-[#c49d68] flex items-center justify-center mx-auto text-3xl font-black">
          404
        </div>

        <div className="space-y-2">
          <h1 className="text-2xl font-black text-[#13382c]">الصفحة غير موجودة</h1>
          <p className="text-xs sm:text-sm text-[#596b60]">
            عذراً، الرابط الذي تحاولين الوصول إليه غير صحيح أو تم نقله. يمكنكِ العودة للصفحة الرئيسية وتصفح كافة المنتجات.
          </p>
        </div>

        <div className="pt-2">
          <Link
            href="/"
            className="inline-flex items-center gap-2 px-6 py-3 rounded-full bg-[#13382c] hover:bg-[#1c4e3e] text-white font-bold text-xs shadow-md transition"
          >
            <span>العودة للرئيسية</span>
            <ArrowLeft className="w-4 h-4" />
          </Link>
        </div>
      </div>
    </div>
  );
}
