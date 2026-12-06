'use client';

import React from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useCart } from '@/providers/CartProvider';
import { useRealtimeCatalog } from '@/providers/RealtimeSyncProvider';
import { CartStockAlert } from '@/components/cart/CartStockAlert';
import { formatPrice } from '@/lib/utils';
import { X, Trash2, Plus, Minus, ShoppingBag, ArrowLeft, ShieldCheck, Truck } from 'lucide-react';

export function CartDrawer() {
  const {
    items,
    isDrawerOpen,
    closeDrawer,
    updateQuantity,
    removeItem,
    totalItemsCount,
    subtotal,
    totalSavings,
  } = useCart();
  const { getCartStockIssue } = useRealtimeCatalog();

  if (!isDrawerOpen) return null;

  const FREE_SHIPPING_THRESHOLD = 500;
  const progressToFreeShipping = Math.min(100, Math.round((subtotal / FREE_SHIPPING_THRESHOLD) * 100));
  const remainingForFreeShipping = Math.max(0, FREE_SHIPPING_THRESHOLD - subtotal);

  return (
    <div className="fixed inset-0 z-50 overflow-hidden">
      {/* Backdrop */}
      <div 
        className="fixed inset-0 bg-black/60 backdrop-blur-xs transition-opacity duration-300"
        onClick={closeDrawer}
        aria-hidden="true"
      />

      <div className="fixed inset-y-0 left-0 max-w-full flex pl-0 md:pl-10">
        <div className="w-screen max-w-md bg-white shadow-2xl flex flex-col transform transition-transform duration-300 ease-in-out">
          
          {/* Header */}
          <div className="p-4 border-b border-[#e5ded3] bg-[#fbf9f5] flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-9 h-9 rounded-full bg-[#13382c] text-white flex items-center justify-center font-bold text-sm">
                {totalItemsCount}
              </div>
              <div>
                <h2 className="text-lg font-bold text-[#13382c]">سلة المشتريات</h2>
                <p className="text-xs text-[#596b60]">منتجات طبيعية معتمدة 100%</p>
              </div>
            </div>
            <button
              onClick={closeDrawer}
              className="p-2 rounded-full hover:bg-neutral-200 text-neutral-600 transition"
              aria-label="إغلاق السلة"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Free Shipping Progress */}
          <div className="bg-[#eef5f1] p-3 border-b border-[#d8e6de] text-xs">
            <div className="flex items-center justify-between mb-1 text-[#13382c] font-medium">
              <span className="flex items-center gap-1">
                <Truck className="w-3.5 h-3.5 text-[#13382c]" />
                {remainingForFreeShipping > 0
                  ? `أضف ${formatPrice(remainingForFreeShipping)} للحصول على شحن مجاني!`
                  : 'تهانينا! حصلت على شحن مجاني لكافة محافظات مصر 🎉'}
              </span>
              <span>{progressToFreeShipping}%</span>
            </div>
            <div className="w-full bg-[#d2e4d9] h-2 rounded-full overflow-hidden">
              <div
                className="bg-[#13382c] h-full rounded-full transition-all duration-500"
                style={{ width: `${progressToFreeShipping}%` }}
              />
            </div>
          </div>

          {/* Items List */}
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {items.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center p-6 space-y-4">
                <div className="w-20 h-20 rounded-full bg-[#f4efe6] flex items-center justify-center text-[#c49d68]">
                  <ShoppingBag className="w-10 h-10" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-base font-bold text-[#13382c]">سلتك فارغة حالياً</h3>
                  <p className="text-xs text-[#596b60] max-w-xs">
                    استكشف أفضل تركيبات التخسيس ونحت القوام ومستحضرات العناية الطبيعية وابدأ رحلة التغيير اليوم.
                  </p>
                </div>
                <button
                  onClick={closeDrawer}
                  className="px-6 py-2.5 rounded-xl bg-[#13382c] text-white text-sm font-semibold hover:bg-[#1c4e3e] transition shadow-md"
                >
                  تسوق المنتجات الأكثر طلباً
                </button>
              </div>
            ) : (
              items.map((item) => {
                const issue = getCartStockIssue(item.productId, item.quantity);
                return (
                <div key={item.id} className="space-y-1">
                <div
                  className="flex gap-3 p-3 rounded-xl border border-[#e5ded3] bg-[#fbf9f5]/50 hover:border-[#c49d68]/60 transition"
                >
                  <div className="relative w-20 h-20 shrink-0 rounded-lg overflow-hidden bg-white border border-[#e5ded3]">
                    <Image
                      src={item.image}
                      alt={item.name}
                      fill
                      sizes="80px"
                      className="object-cover"
                    />
                  </div>
                  
                  <div className="flex-1 min-w-0 flex flex-col justify-between">
                    <div>
                      <h4 className="text-xs font-bold text-[#13382c] line-clamp-1">
                        {item.name}
                      </h4>
                      {item.variantName && (
                        <p className="text-[11px] text-[#596b60]">{item.variantName}</p>
                      )}
                      <div className="flex items-center gap-2 mt-1">
                        <span className="text-xs font-extrabold text-[#13382c]">
                          {formatPrice(item.price)}
                        </span>
                        {item.originalPrice && item.originalPrice > item.price && (
                          <span className="text-[10px] text-neutral-400 line-through">
                            {formatPrice(item.originalPrice)}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Stepper & Trash */}
                    <div className="flex items-center justify-between mt-2 pt-2 border-t border-[#e5ded3]/60">
                      <div className="flex items-center border border-[#e5ded3] rounded-lg bg-white overflow-hidden">
                        <button
                          onClick={() => updateQuantity(item.id, item.quantity - 1)}
                          className="w-7 h-7 flex items-center justify-center hover:bg-[#f4efe6] text-neutral-600 transition"
                          aria-label="تقليل الكمية"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className="w-8 text-center text-xs font-bold text-[#13382c]">
                          {item.quantity}
                        </span>
                        <button
                          onClick={() => updateQuantity(item.id, item.quantity + 1)}
                          className="w-7 h-7 flex items-center justify-center hover:bg-[#f4efe6] text-neutral-600 transition"
                          aria-label="زيادة الكمية"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>

                      <button
                        onClick={() => removeItem(item.id)}
                        className="text-red-500 hover:text-red-700 p-1 rounded-md transition"
                        title="حذف من السلة"
                        aria-label="حذف المنتج"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
                {issue && (
                  <CartStockAlert
                    issue={issue}
                    onFix={() => {
                      if (issue.soldOut) void removeItem(item.id);
                      else void updateQuantity(item.id, issue.available);
                    }}
                  />
                )}
                </div>
              );
              })
            )}
          </div>

          {/* Footer with Checkout CTA */}
          {items.length > 0 && (
            <div className="p-4 border-t border-[#e5ded3] bg-[#fbf9f5] space-y-3">
              {totalSavings > 0 && (
                <div className="p-2 bg-emerald-50 border border-emerald-200 rounded-lg text-emerald-800 text-xs flex items-center justify-between font-semibold">
                  <span>وفرت مع عروض اليوم:</span>
                  <span>{formatPrice(totalSavings)} 🎉</span>
                </div>
              )}

              <div className="flex items-center justify-between text-sm">
                <span className="text-neutral-600">المجموع الفرعي:</span>
                <span className="text-base font-extrabold text-[#13382c]">
                  {formatPrice(subtotal)}
                </span>
              </div>

              <div className="flex flex-col gap-2 pt-1">
                <Link
                  href="/checkout"
                  prefetch={true}
                  onClick={closeDrawer}
                  className="w-full py-3.5 px-4 rounded-xl bg-[#13382c] hover:bg-[#1c4e3e] text-white font-bold text-center text-sm shadow-lg flex items-center justify-center gap-2 transition"
                >
                  <span>شراء سريع الآن (الدفع عند الاستلام)</span>
                  <ArrowLeft className="w-4 h-4" />
                </Link>

                <Link
                  href="/cart"
                  prefetch={true}
                  onClick={closeDrawer}
                  className="w-full py-2.5 px-4 rounded-xl border border-[#13382c]/30 hover:bg-neutral-100 text-[#13382c] font-semibold text-center text-xs transition"
                >
                  عرض تفاصيل السلة كاملة
                </Link>
              </div>

              <div className="flex items-center justify-center gap-4 pt-1 text-[11px] text-[#596b60]">
                <span className="flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                  دفع آمن 100%
                </span>
                <span className="flex items-center gap-1">
                  <Truck className="w-3.5 h-3.5 text-[#13382c]" />
                  معاينة الشحنة قبل الدفع
                </span>
              </div>
            </div>
          )}

        </div>
      </div>
    </div>
  );
}
