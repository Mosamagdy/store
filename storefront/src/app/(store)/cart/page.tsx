'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useCart } from '@/providers/CartProvider';
import { formatPrice } from '@/lib/utils';
import {
  ShoppingBag,
  ArrowLeft,
  ArrowRight,
  ShieldCheck,
  Truck,
  Tag,
} from 'lucide-react';
import { CartLineItem } from '@/components/cart/CartLineItem';

export default function CartPage() {
  const {
    items,
    updateQuantity,
    removeItem,
    clearCart,
    totalSavings,
    pricing,
    applyCoupon,
    removeCoupon,
    isSyncing,
  } = useCart();

  const [couponCode, setCouponCode] = useState('');
  const [couponError, setCouponError] = useState('');
  const [couponSuccess, setCouponSuccess] = useState('');
  const [couponBusy, setCouponBusy] = useState(false);

  const applyCouponForm = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = couponCode.trim();
    if (!code) return;
    setCouponBusy(true);
    setCouponError('');
    setCouponSuccess('');
    const result = await applyCoupon(code);
    setCouponBusy(false);
    if (result.ok) {
      setCouponSuccess(result.message);
      setCouponCode('');
    } else {
      setCouponError(result.message);
    }
  };

  if (items.length === 0) {
    return (
      <div className="py-20 bg-[#fbf9f5]">
        <div className="max-w-xl mx-auto px-4 text-center space-y-6">
          <div className="w-24 h-24 rounded-full bg-[#f4efe6] flex items-center justify-center text-[#c49d68] mx-auto shadow-inner">
            <ShoppingBag className="w-12 h-12" />
          </div>
          <div className="space-y-2">
            <h1 className="text-2xl font-black text-[#13382c]">سلة المشتريات فارغة</h1>
            <p className="text-xs sm:text-sm text-[#596b60]">
              لم تقومي بإضافة أي منتجات للسلة بعد. استكشفي أقوى تركيبات التخسيس ونحت القوام والعناية الطبيعية وابدأي تجربة مميزة اليوم.
            </p>
          </div>
          <Link
            href="/products"
            prefetch={true}
            className="inline-flex items-center gap-2 px-8 py-3.5 rounded-full bg-[#13382c] hover:bg-[#1c4e3e] text-white font-bold text-sm shadow-md transition"
          >
            <span>تصفح المنتجات الآن</span>
            <ArrowLeft className="w-4 h-4" />
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="py-10 bg-[#fbf9f5]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        
        <div className="flex items-center justify-between border-b border-[#e5ded3] pb-4">
          <h1 className="text-2xl sm:text-3xl font-black text-[#13382c]">
            سلة المشتريات ({items.length} منتجات)
          </h1>
          <button
            onClick={() => void clearCart()}
            className="text-xs font-semibold text-red-600 hover:text-red-800 transition"
          >
            تفريغ السلة بالكامل
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          
          <div className="lg:col-span-8 space-y-4">
            {items.map((item) => (
              <CartLineItem
                key={item.id}
                item={item}
                onUpdateQuantity={(id, qty) => void updateQuantity(id, qty)}
                onRemove={(id) => void removeItem(id)}
              />
            ))}

            <div className="flex items-center justify-between pt-4">
              <Link
                href="/products"
                className="text-xs font-bold text-[#13382c] hover:text-[#c49d68] flex items-center gap-1.5 transition"
              >
                <ArrowRight className="w-4 h-4" />
                <span>متابعة التسوق وإضافة منتجات أخرى</span>
              </Link>
            </div>
          </div>

          <div className="lg:col-span-4 bg-white rounded-3xl border border-[#e5ded3] p-6 shadow-sm space-y-6">
            <h3 className="text-lg font-black text-[#13382c] border-b border-[#f4efe6] pb-3">
              ملخص الطلب
            </h3>

            <form onSubmit={(e) => void applyCouponForm(e)} className="space-y-2">
              <label className="text-xs font-bold text-[#13382c] flex items-center gap-1">
                <Tag className="w-3.5 h-3.5 text-[#c49d68]" />
                <span>هل لديكِ كوبون خصم؟</span>
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="أدخلي كود الخصم"
                  value={couponCode}
                  onChange={(e) => setCouponCode(e.target.value)}
                  className="flex-1 px-3 py-2 text-xs bg-[#fbf9f5] border border-[#e5ded3] rounded-xl focus:outline-none focus:border-[#13382c]"
                />
                <button
                  type="submit"
                  disabled={couponBusy || isSyncing}
                  className="px-4 py-2 bg-[#13382c] hover:bg-[#1c4e3e] text-white text-xs font-bold rounded-xl transition disabled:opacity-60"
                >
                  تطبيق
                </button>
              </div>
              {pricing.couponCode && (
                <div className="flex items-center justify-between text-[11px] text-emerald-700 font-bold">
                  <span>الكوبون المطبق: {pricing.couponCode}</span>
                  <button
                    type="button"
                    className="underline"
                    onClick={() => void removeCoupon()}
                  >
                    إزالة
                  </button>
                </div>
              )}
              {couponSuccess && (
                <p className="text-[11px] text-emerald-600 font-bold">{couponSuccess}</p>
              )}
              {couponError && (
                <p className="text-[11px] text-red-500 font-bold">{couponError}</p>
              )}
            </form>

            <div className="space-y-2.5 text-xs text-[#596b60] border-t border-[#f4efe6] pt-4">
              <div className="flex items-center justify-between">
                <span>المجموع الفرعي:</span>
                <span className="font-bold text-[#1a241f]">{formatPrice(pricing.subtotal)}</span>
              </div>

              {pricing.discountTotal > 0 && (
                <div className="flex items-center justify-between text-emerald-700 font-bold">
                  <span>الخصم:</span>
                  <span>- {formatPrice(pricing.discountTotal)}</span>
                </div>
              )}

              <div className="flex items-center justify-between">
                <span>الشحن والتوصيل:</span>
                <span className="font-bold text-[#1a241f]">
                  {pricing.shipping === 0 ? (
                    <span className="text-[#596b60]">يُحسب عند إتمام الطلب</span>
                  ) : (
                    formatPrice(pricing.shipping)
                  )}
                </span>
              </div>

              {totalSavings > 0 && (
                <div className="p-2 rounded-xl bg-amber-50 text-amber-800 text-[11px] font-bold">
                  إجمالي التوفير مع عروض اليوم: {formatPrice(totalSavings + pricing.discountTotal)}
                </div>
              )}
            </div>

            <div className="border-t border-[#e5ded3] pt-4 flex items-center justify-between text-base">
              <span className="font-bold text-[#13382c]">الإجمالي النهائي:</span>
              <span className="text-xl font-black text-[#13382c]">
                {formatPrice(pricing.total)}
              </span>
            </div>

            <Link
              href="/checkout"
              prefetch={true}
              className="w-full py-4 px-4 rounded-2xl bg-[#13382c] hover:bg-[#1c4e3e] text-white font-black text-sm text-center shadow-lg transition flex items-center justify-center gap-2"
            >
              <span>المتابعة لإتمام الطلب</span>
              <ArrowLeft className="w-4 h-4" />
            </Link>

            <div className="space-y-2 pt-2 border-t border-[#f4efe6] text-[11px] text-[#596b60]">
              <div className="flex items-center gap-1.5">
                <Truck className="w-3.5 h-3.5 text-[#13382c]" />
                <span>توصيل خلال 24 - 48 ساعة لباب منزلك</span>
              </div>
              <div className="flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-[#13382c]" />
                <span>معاينة المنتجات بالكامل قبل دفع الفاتورة</span>
              </div>
            </div>

          </div>

        </div>

      </div>
    </div>
  );
}
