import React from 'react';

export default function ProductDetailLoading() {
  return (
    <div className="py-8 bg-[#fbf9f5] min-h-[80vh]" dir="rtl">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10 animate-pulse">
        {/* Breadcrumb Skeleton */}
        <div className="h-4 w-64 bg-[#e8e2d5] rounded-full" />

        {/* Product Layout Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14">
          {/* Media Column (6 cols) */}
          <div className="lg:col-span-6 space-y-4">
            <div className="w-full aspect-square rounded-3xl bg-[#ded7c8]" />
            <div className="flex gap-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="w-20 h-20 rounded-xl bg-[#e8e2d5]" />
              ))}
            </div>
          </div>

          {/* Details Column (6 cols) */}
          <div className="lg:col-span-6 space-y-6">
            <div className="h-4 w-32 bg-[#e8e2d5] rounded-full" />
            <div className="h-8 sm:h-10 w-4/5 bg-[#ded7c8] rounded-2xl" />
            <div className="h-4 w-36 bg-[#e8e2d5] rounded-full" />
            <div className="h-10 w-48 bg-[#ded7c8] rounded-xl" />
            <div className="space-y-2 pt-4">
              <div className="h-3 w-full bg-[#f0eae0] rounded-full" />
              <div className="h-3 w-5/6 bg-[#f0eae0] rounded-full" />
              <div className="h-3 w-4/6 bg-[#f0eae0] rounded-full" />
            </div>
            <div className="pt-6 grid grid-cols-2 gap-4">
              <div className="h-14 bg-[#ded7c8] rounded-2xl" />
              <div className="h-14 bg-[#ded7c8] rounded-2xl" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
