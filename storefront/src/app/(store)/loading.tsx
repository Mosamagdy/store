import React from 'react';

export default function StoreLoading() {
  return (
    <div className="min-h-[70vh] max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8 animate-pulse" dir="rtl">
      {/* Skeleton Header Banner */}
      <div className="space-y-3 max-w-xl">
        <div className="h-4 w-32 bg-[#e8e2d5] rounded-full" />
        <div className="h-8 sm:h-10 w-3/4 bg-[#ded7c8] rounded-2xl" />
        <div className="h-4 w-1/2 bg-[#e8e2d5] rounded-full" />
      </div>

      {/* Skeleton Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 sm:gap-8 pt-4">
        {[1, 2, 3, 4, 5, 6].map((i) => (
          <div key={i} className="bg-white rounded-3xl p-5 border border-[#ebe6dd] space-y-4">
            <div className="w-full aspect-4/3 rounded-2xl bg-[#f0eae0]" />
            <div className="space-y-2">
              <div className="h-3 w-20 bg-[#e8e2d5] rounded-full" />
              <div className="h-5 w-4/5 bg-[#ded7c8] rounded-xl" />
              <div className="h-3 w-full bg-[#f0eae0] rounded-full" />
            </div>
            <div className="pt-4 border-t border-[#f4efe6] flex items-center justify-between">
              <div className="h-6 w-24 bg-[#ded7c8] rounded-lg" />
              <div className="h-8 w-24 bg-[#e8e2d5] rounded-full" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
