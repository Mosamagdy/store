'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { RotateCcw } from 'lucide-react';

export default function ErrorBoundary({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // Log the error to an error reporting service
    console.error('App Error:', error);
  }, [error]);

  return (
    <div className="min-h-[70vh] flex items-center justify-center py-20 px-4 bg-[#fbf9f5]">
      <div className="max-w-md mx-auto text-center space-y-6">
        <div className="w-16 h-16 rounded-2xl bg-red-100 text-red-600 flex items-center justify-center mx-auto">
          <RotateCcw className="w-8 h-8" />
        </div>

        <div className="space-y-2">
          <h1 className="text-2xl font-black text-[#13382c]">حدث خطأ غير متوقع</h1>
          <p className="text-xs sm:text-sm text-[#596b60]">
            نعتذر عن هذا الخطأ المؤقت. يرجى إعادة المحاولة أو العودة إلى الصفحة الرئيسية.
          </p>
        </div>

        <div className="flex items-center justify-center gap-3 pt-2">
          <button
            onClick={() => reset()}
            className="px-6 py-3 rounded-full bg-[#13382c] hover:bg-[#1c4e3e] text-white font-bold text-xs shadow-md transition cursor-pointer"
          >
            إعادة المحاولة
          </button>
          <Link
            href="/"
            className="px-6 py-3 rounded-full border border-[#13382c] text-[#13382c] font-bold text-xs hover:bg-[#f4efe6] transition"
          >
            الصفحة الرئيسية
          </Link>
        </div>
      </div>
    </div>
  );
}
