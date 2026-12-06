import React from 'react';

export default function ProductsLoading() {
  return (
    <div className="py-10 bg-[#fbf9f5] min-h-[75vh]" dir="rtl">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8 animate-pulse">
        {/* Banner Skeleton */}
        <div className="space-y-3">
          <div className="h-4 w-36 bg-[#e8e2d5] rounded-full" />
          <div className="h-8 sm:h-10 w-80 bg-[#ded7c8] rounded-2xl" />
          <div className="h-4 w-96 max-w-full bg-[#e8e2d5] rounded-full" />
        </div>

        {/* Filter Pills Skeleton */}
        <div className="flex items-center gap-2 overflow-hidden py-2">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="h-10 w-28 bg-[#ded7c8] rounded-full shrink-0" />
          ))}
        </div>

        {/* Product Cards Grid Skeleton (4 cols) */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
          {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
            <div key={i} className="bg-white rounded-2xl border border-[#e5ded3] overflow-hidden p-4 space-y-4">
              <div className="w-full aspect-square rounded-xl bg-[#f0eae0]" />
              <div className="space-y-2">
                <div className="h-3 w-16 bg-[#e8e2d5] rounded-full" />
                <div className="h-4 w-3/4 bg-[#ded7c8] rounded-lg" />
                <div className="h-3 w-full bg-[#f0eae0] rounded-full" />
              </div>
              <div className="pt-3 border-t border-[#f4efe6] flex items-center justify-between">
                <div className="h-5 w-20 bg-[#ded7c8] rounded-md" />
                <div className="h-8 w-20 bg-[#e8e2d5] rounded-xl" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
