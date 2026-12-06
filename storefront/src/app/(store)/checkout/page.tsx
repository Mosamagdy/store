'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useCart } from '@/providers/CartProvider';
import { useAuth } from '@/providers/AuthProvider';
import { formatPrice } from '@/lib/utils';
import {
  shippingService,
  checkoutService,
  userService,
  paymentsService,
  ApiRequestError,
} from '@/lib/api';
import {
  clearCheckoutIdempotencyKey,
  getOrCreateCheckoutIdempotencyKey,
  shouldRetainCheckoutIdempotencyKey,
} from '@/lib/checkout-idempotency';
import { rememberPendingPayment } from '@/lib/payments/pending-payment';
import { mapCentsPricing, type ServerCartPricing } from '@/lib/cart/server-pricing';
import { ShippingZone, SavedAddress } from '@/types';
import { 
  ShieldCheck, 
  CheckCircle2, 
  ArrowLeft, 
  CreditCard,
  Banknote,
  Sparkles,
  PhoneCall,
  UserCheck,
  Lock,
  MapPin,
  Loader2
} from 'lucide-react';

function mapPreviewResponse(raw: unknown): ServerCartPricing | null {
  if (!raw || typeof raw !== 'object') return null;
  const body = raw as { pricing?: Record<string, unknown>; couponCode?: string | null };
  const pricing = (body.pricing ?? body) as {
    subtotalCents?: number;
    discountTotalCents?: number;
    shippingCents?: number;
    totalCents?: number;
    currency?: string;
    coupon?: { code?: string } | null;
  };
  if (typeof pricing.totalCents !== 'number') return null;
  const couponCode =
    body.couponCode ?? pricing.coupon?.code ?? null;
  return mapCentsPricing(pricing, couponCode);
}

export default function CheckoutPage() {
  const { items, clearCart, reloadCart, pricing: cartPricing } = useCart();
  const { user, isAuthenticated, isLoading: authLoading, openAuthModal } = useAuth();
  
  const [zones, setZones] = useState<ShippingZone[]>([]);
  const [zonesError, setZonesError] = useState('');
  const [selectedZoneCode, setSelectedZoneCode] = useState('');
  const [savedAddresses, setSavedAddresses] = useState<SavedAddress[]>([]);
  const [preview, setPreview] = useState<ServerCartPricing | null>(null);
  const [previewError, setPreviewError] = useState('');

  const [formData, setFormData] = useState({
    fullName: '',
    phone: '',
    altPhone: '',
    city: '',
    address: '',
    notes: '',
    paymentMethod: 'cod', // Cash on delivery
  });

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [orderSuccess, setOrderSuccess] = useState(false);
  const [orderNumber, setOrderNumber] = useState('');
  const [checkoutStockError, setCheckoutStockError] = useState('');

  // Guests cannot pay — prompt account creation as soon as checkout opens.
  useEffect(() => {
    if (authLoading || isAuthenticated) return;
    openAuthModal(
      'register',
      undefined,
      {
        title: 'سجّل دخولك قبل الدفع',
        subtitle: 'الدفع وإتمام الطلب متاحين للحسابات المسجّلة فقط.',
      },
    );
  }, [authLoading, isAuthenticated, openAuthModal]);

  // Fetch shipping zones (labels only — money comes from /checkout/preview)
  useEffect(() => {
    let isMounted = true;
    shippingService.getZones('ar').then((fetchedZones) => {
      if (!isMounted) return;
      if (fetchedZones.length > 0) {
        setZones(fetchedZones);
        setZonesError('');
        const hasCairo = fetchedZones.some((z) => z.code === 'cairo');
        setSelectedZoneCode(hasCairo ? 'cairo' : fetchedZones[0].code);
      } else {
        setZones([]);
        setZonesError('تعذر تحميل مناطق الشحن. حدّثي الصفحة أو حاولي لاحقاً.');
      }
    });
    return () => {
      isMounted = false;
    };
  }, []);

  // Fetch saved addresses if customer is authenticated
  const loadSavedAddresses = useCallback(async () => {
    if (!isAuthenticated) return;
    try {
      const list = await userService.getAddresses();
      setSavedAddresses(list);
      
      // Auto-fill default address if form is empty
      const defaultAddr = list.find((a) => a.isDefault) || list[0];
      if (defaultAddr) {
        setFormData((prev) => ({
          ...prev,
          fullName: prev.fullName || defaultAddr.receiverName || '',
          phone: prev.phone || defaultAddr.phone || '',
          city: prev.city || defaultAddr.city || '',
          address: prev.address || defaultAddr.street || '',
        }));
      }
    } catch {
      // Ignored
    }
  }, [isAuthenticated]);

  useEffect(() => {
    queueMicrotask(() => {
      void loadSavedAddresses();
    });
  }, [loadSavedAddresses]);

  // Auto-fill customer name and phone when authenticated
  useEffect(() => {
    if (user) {
      queueMicrotask(() => {
        setFormData((prev) => ({
          ...prev,
          fullName: prev.fullName || user.name || '',
          phone: prev.phone || user.phone || '',
        }));
      });
    }
  }, [user]);

  const currentZone = zones.find((z) => z.code === selectedZoneCode) || zones[0] || {
    code: 'cairo',
    nameAr: 'القاهرة',
    nameEn: 'Cairo',
    shippingCost: 0,
    shippingCostCents: 0,
    freeOverAmount: 0,
    etaMinDays: 1,
    etaMaxDays: 2,
  };

  const paymentMethodApi = formData.paymentMethod === 'card' ? 'ONLINE' : 'COD';

  const buildCheckoutPayload = useCallback(
    () => ({
      paymentMethod: paymentMethodApi as 'COD' | 'ONLINE',
      shippingAddress: {
        governorateCode: currentZone.code,
        city: formData.city,
        street: formData.address,
      },
      customer: {
        name: formData.fullName,
        phone: formData.phone,
        email: user?.email,
      },
      couponCode: cartPricing.couponCode || undefined,
      notes: formData.notes || undefined,
    }),
    [
      paymentMethodApi,
      currentZone.code,
      formData.city,
      formData.address,
      formData.fullName,
      formData.phone,
      formData.notes,
      user?.email,
      cartPricing.couponCode,
    ],
  );

  const canPreview =
    items.length > 0 && Boolean(formData.city) && Boolean(formData.address);

  // Server preview totals (QA-0073) — never invent shipping/discount client-side.
  useEffect(() => {
    if (!canPreview) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const raw = await checkoutService.preview(buildCheckoutPayload());
          if (cancelled) return;
          const next = mapPreviewResponse(raw);
          setPreview(next);
          setPreviewError(next ? '' : 'تعذر حساب الإجمالي من الخادم');
        } catch (err) {
          if (cancelled) return;
          setPreviewError(err instanceof Error ? err.message : 'تعذر تحديث الأسعار');
        }
      })();
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [canPreview, selectedZoneCode, paymentMethodApi, buildCheckoutPayload]);

  const display = (canPreview ? preview : null) ?? cartPricing;

  // Actual Order Placement Execution
  const executePlaceOrder = async () => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    setCheckoutStockError('');
    const idempotencyKey = getOrCreateCheckoutIdempotencyKey();
    const payload = buildCheckoutPayload();
    try {
      // Re-preview immediately before place; block if totals moved (QA-0073).
      const freshRaw = await checkoutService.preview(payload);
      const fresh = mapPreviewResponse(freshRaw);
      if (!fresh) {
        throw new Error('تعذر التحقق من إجمالي الطلب قبل التأكيد');
      }
      if (
        preview && preview.totalCents !== fresh.totalCents
      ) {
        setPreview(fresh);
        setCheckoutStockError(
          'تغيّر إجمالي الطلب أو الشحن. راجعي الملخص ثم أكّدي مرة أخرى.',
        );
        clearCheckoutIdempotencyKey();
        return;
      }
      setPreview(fresh);

      const placed = await checkoutService.placeOrder(
        { ...payload, confirm: true },
        undefined,
        idempotencyKey,
      );

      clearCheckoutIdempotencyKey();
      const orderId = placed?.order?.id;
      const orderNum = placed?.order?.orderNumber || '';
      if (!orderId || !orderNum) {
        throw new Error('تم إنشاء الطلب دون رقم — تواصلي مع الدعم');
      }

      // ONLINE: start Paymob intention then full-page redirect (QA-0066). Never iframe.
      if (payload.paymentMethod === 'ONLINE') {
        const accessToken = placed.claimToken;
        rememberPendingPayment({
          orderId,
          orderNumber: orderNum,
          accessToken: accessToken ?? null,
        });
        const started = await paymentsService.createPaymobPayment({
          orderId,
          accessToken: accessToken ?? undefined,
          claimToken: accessToken ?? undefined,
        });
        if (started.status !== 'STARTED' || !started.checkoutUrl) {
          throw new Error(
            started.status === 'NOT_STARTED'
              ? started.message || 'بوابة الدفع غير مهيأة حالياً'
              : 'تعذر بدء الدفع الإلكتروني',
          );
        }
        await clearCart();
        window.location.assign(started.checkoutUrl);
        return;
      }

      setOrderNumber(orderNum);
      setOrderSuccess(true);
      await clearCart();
    } catch (err) {
      const status = err instanceof ApiRequestError ? err.status : undefined;
      if (!shouldRetainCheckoutIdempotencyKey(status)) {
        clearCheckoutIdempotencyKey();
      }
      if (err instanceof ApiRequestError && err.status === 409 && err.code === 'INSUFFICIENT_STOCK') {
        setCheckoutStockError(
          err.message || 'بعض المنتجات في سلتك لم تعد متوفرة بالكمية المطلوبة. عدّلي السلة ثم أعيدي المحاولة.'
        );
        await reloadCart();
        return;
      }
      if (
        err instanceof ApiRequestError &&
        (err.status === 503 || err.code === 'SERVICE_BUSY')
      ) {
        setCheckoutStockError(
          'الخادم مشغول حالياً بإتمام طلبات أخرى. انتظري لحظات ثم أعيدي المحاولة — لن يُنشأ طلب مكرر.',
        );
        return;
      }
      setCheckoutStockError(
        err instanceof Error ? err.message : 'تعذر إتمام الطلب. تأكدي من البيانات وحاولي مجدداً.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  // Form Submit Interceptor: Requires customer authentication before finalizing order
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    // If customer is NOT authenticated, intercept and open the eye-catching Auth Modal!
    // Customer's form data is completely preserved in state.
    if (!isAuthenticated) {
      openAuthModal(
        'register',
        () => {
          void executePlaceOrder();
        },
        {
          title: 'سجّل دخولك لتأكيد الطلب والدفع',
          subtitle: 'مش هتقدر تكمّل الدفع من غير حساب. سجّل أو اعمل حساب جديد خلال ثوانٍ.',
        },
      );
      return;
    }

    // Customer is authenticated -> proceed directly!
    await executePlaceOrder();
  };

  if (orderSuccess) {
    return (
      <div className="py-16 sm:py-24 bg-[#fbf9f5]">
        <div className="max-w-xl mx-auto px-4 text-center space-y-6">
          <div className="w-20 h-20 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto shadow-md">
            <CheckCircle2 className="w-12 h-12" />
          </div>

          <div className="space-y-2">
            <span className="text-xs font-bold text-[#c49d68]">تم تسجيل طلبك بنجاح!</span>
            <h1 className="text-2xl sm:text-3xl font-black text-[#13382c]">
              شكراً لثقتكِ في معمل إكسير (Elixir Labs)
            </h1>
            <p className="text-sm font-extrabold text-[#13382c] bg-white py-2 px-4 rounded-xl border border-[#e5ded3] inline-block">
              رقم الطلب: {orderNumber}
            </p>
            <p className="text-xs sm:text-sm text-[#596b60] max-w-md mx-auto leading-relaxed pt-2">
              تم ربط الطلب بحسابك الشخصي. سيقوم أحد ممثلي فريق خدمة العملاء بالتواصل معكِ عبر الهاتف أو الواتساب خلال دقائق لتأكيد تفاصيل الشحن. شحنتكِ ستصلكِ خلال 24 - 48 ساعة مع إمكانية المعاينة قبل الدفع.
            </p>
          </div>

          <div className="p-4 rounded-2xl bg-white border border-[#e5ded3] space-y-2 text-xs text-[#13382c] font-bold text-right">
            <div className="flex items-center gap-2 text-emerald-700">
              <Sparkles className="w-4 h-4" />
              <span>تم تفعيل خدمة المتابعة الطبية المجانية لأسبوعين</span>
            </div>
            <p className="text-[11px] text-[#596b60] font-normal">
              ستصلكِ رسالة واتساب من استشاري التغذية المتابع لحالتكِ فور استلام الشحنة.
            </p>
          </div>

          <div className="pt-4 flex flex-col sm:flex-row items-center justify-center gap-3">
            <a
              href={`https://wa.me/201000000000?text=${encodeURIComponent(`مرحباً، قمت بعمل طلب رقم ${orderNumber} وأريد تأكيده.`)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full sm:w-auto px-6 py-3.5 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs sm:text-sm shadow-md transition flex items-center justify-center gap-2"
            >
              <PhoneCall className="w-4 h-4" />
              <span>متابعة حالة الطلب عبر واتساب</span>
            </a>

            <Link
              href="/"
              className="w-full sm:w-auto px-6 py-3.5 rounded-full bg-[#13382c] hover:bg-[#1c4e3e] text-white font-bold text-xs sm:text-sm transition"
            >
              العودة للرئيسية
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="py-20 bg-[#fbf9f5] text-center space-y-4">
        <h2 className="text-xl font-bold text-[#13382c]">لا توجد منتجات في السلة لإتمام الطلب</h2>
        <Link
          href="/products"
          className="inline-flex px-6 py-3 rounded-full bg-[#13382c] text-white text-xs font-bold"
        >
          تصفح المنتجات الآن
        </Link>
      </div>
    );
  }

  return (
    <div className="py-10 bg-[#fbf9f5]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        
        {/* Header */}
        <div className="space-y-1 border-b border-[#e5ded3] pb-4">
          <span className="text-xs font-bold text-[#c49d68]">الدفع الآمن والمضمون</span>
          <h1 className="text-2xl sm:text-3xl font-black text-[#13382c]">
            إتمام الطلب (الدفع عند الاستلام مع المعاينة)
          </h1>
          <p className="text-xs text-[#596b60]">
            ادخلي بياناتكِ وسيتم توصيل الشحنة لباب منزلك مع حق المعاينة الكاملة قبل سداد أي مبلغ
          </p>
        </div>

        {/* Authentication Notice Banner */}
        {!isAuthenticated ? (
          <div className="p-4 rounded-2xl bg-[#faf5ed] border border-[#eedfc9] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs animate-in fade-in">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-full bg-[#c49d68]/20 text-[#b08852] flex items-center justify-center shrink-0">
                <Lock className="w-4 h-4" />
              </div>
              <div>
                <p className="font-bold text-[#13382c]">
                  هل لديكِ حساب مسجل بالفعل في إكسير؟
                </p>
                <p className="text-[#596b60] text-[11px]">
                  سجّلي الدخول الآن لاسترداد عناوينك وبياناتك المحفوظة فوراً، أو أدخلي البيانات أدناه وسيُطلب منك تسجيل الدخول بخطوة واحدة قبل تأكيد الدفع.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => openAuthModal('login')}
              className="self-start sm:self-auto py-2 px-4 rounded-xl bg-[#0f281e] hover:bg-[#1a3d2f] text-white font-bold text-xs transition cursor-pointer shadow-2xs whitespace-nowrap"
            >
              تسجيل الدخول الآن
            </button>
          </div>
        ) : (
          <div className="p-3.5 rounded-2xl bg-[#eef5f1] border border-[#d8e6de] flex items-center justify-between text-xs text-[#13382c]">
            <div className="flex items-center gap-2">
              <UserCheck className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>
                أنت مسجل الدخول باسم: <strong>{user?.name || user?.email}</strong> ({user?.email}) ✓
              </span>
            </div>
            <span className="text-[10px] font-bold text-emerald-800 bg-white/70 py-1 px-2.5 rounded-lg border border-[#d8e6de]">
              حساب موثق
            </span>
          </div>
        )}

        {/* 
          Responsive Grid:
          - Mobile: col-12 (grid-cols-1)
          - Laptop/Desktop: lg:grid-cols-12 (7 cols form, 5 cols summary)
        */}
        <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          
          {/* Customer Form (Col-12 on mobile, Col-7 on desktop) */}
          <div className="lg:col-span-7 bg-white rounded-3xl border border-[#e5ded3] p-6 sm:p-8 shadow-sm space-y-6">
            
            <div className="flex items-center justify-between border-b border-[#f4efe6] pb-3">
              <h2 className="text-base font-extrabold text-[#13382c] flex items-center gap-2">
                <span className="w-6 h-6 rounded-full bg-[#13382c] text-white text-xs flex items-center justify-center font-bold">1</span>
                <span>بيانات التوصيل والتواصل</span>
              </h2>

              {/* Quick Saved Addresses selection for logged-in user */}
              {savedAddresses.length > 0 && (
                <span className="text-[11px] text-[#596b60] font-bold">
                  {savedAddresses.length} عنوان محفوظ
                </span>
              )}
            </div>

            {/* Saved Address Quick Selector */}
            {savedAddresses.length > 0 && (
              <div className="p-3 rounded-2xl bg-[#fbf9f5] border border-[#e5ded3] space-y-2">
                <span className="text-[11px] font-bold text-[#13382c] flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-[#c49d68]" />
                  <span>اختاري من عناوينكِ المحفوظة للتعبئة السريعة:</span>
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {savedAddresses.map((addr) => (
                    <button
                      type="button"
                      key={addr.id}
                      onClick={() => {
                        setFormData((prev) => ({
                          ...prev,
                          fullName: addr.receiverName,
                          phone: addr.phone,
                          city: addr.city || prev.city,
                          address: addr.street,
                        }));
                        const matchingZone = zones.find(
                          (z) => z.nameAr === addr.governorate || z.nameEn.toLowerCase() === addr.governorate.toLowerCase()
                        );
                        if (matchingZone) {
                          setSelectedZoneCode(matchingZone.code);
                        }
                      }}
                      className="p-2.5 rounded-xl border border-[#e5ded3] bg-white hover:border-[#13382c] hover:bg-[#eef5f1]/50 text-right text-xs transition cursor-pointer"
                    >
                      <p className="font-bold text-[#13382c]">{addr.label || 'عنوان'} ({addr.receiverName})</p>
                      <p className="text-[10px] text-[#596b60] truncate">{addr.governorate} - {addr.street}</p>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-4">
              {/* Full Name */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-[#13382c]">
                  الاسم الكامل (ثلاثي) <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="مثال: سارة أحمد محمود"
                  value={formData.fullName}
                  onChange={(e) => setFormData({ ...formData, fullName: e.target.value })}
                  className="w-full px-4 py-3 text-xs sm:text-sm bg-[#fbf9f5] border border-[#e5ded3] rounded-xl focus:outline-none focus:border-[#13382c]"
                />
              </div>

              {/* Phone & Alt Phone */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-[#13382c]">
                    رقم الهاتف المحمول (الواتساب) <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="tel"
                    required
                    placeholder="010XXXXXXXX"
                    value={formData.phone}
                    onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                    className="w-full px-4 py-3 text-xs sm:text-sm bg-[#fbf9f5] border border-[#e5ded3] rounded-xl focus:outline-none focus:border-[#13382c]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-[#13382c]">
                    رقم هاتف إضافي (اختياري)
                  </label>
                  <input
                    type="tel"
                    placeholder="رقم هاتف بديل للطوارئ"
                    value={formData.altPhone}
                    onChange={(e) => setFormData({ ...formData, altPhone: e.target.value })}
                    className="w-full px-4 py-3 text-xs sm:text-sm bg-[#fbf9f5] border border-[#e5ded3] rounded-xl focus:outline-none focus:border-[#13382c]"
                  />
                </div>
              </div>

              {/* Governorate & City */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-[#13382c]">
                      المحافظة <span className="text-red-500">*</span>
                    </label>
                    <span className="text-[10px] text-[#596b60]">
                      توصيل خلال {currentZone.etaMinDays} - {currentZone.etaMaxDays} أيام
                    </span>
                  </div>
                  <select
                    value={selectedZoneCode}
                    onChange={(e) => setSelectedZoneCode(e.target.value)}
                    className="w-full px-4 py-3 text-xs sm:text-sm bg-[#fbf9f5] border border-[#e5ded3] rounded-xl focus:outline-none focus:border-[#13382c] cursor-pointer"
                  >
                    {zones.map((zone) => (
                      <option key={zone.code} value={zone.code}>
                        {zone.nameAr} ({zone.shippingCost} ج.م)
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-[#13382c]">
                    المدينة / المنطقة / الحي <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="مثال: المعادي / مدينة نصر / الدقي"
                    value={formData.city}
                    onChange={(e) => setFormData({ ...formData, city: e.target.value })}
                    className="w-full px-4 py-3 text-xs sm:text-sm bg-[#fbf9f5] border border-[#e5ded3] rounded-xl focus:outline-none focus:border-[#13382c]"
                  />
                </div>
              </div>

              {/* Detailed Address */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-[#13382c]">
                  العنوان بالتفصيل (اسم الشارع، رقم العمارة، رقم الشقة، علامة مميزة) <span className="text-red-500">*</span>
                </label>
                <textarea
                  required
                  rows={2}
                  placeholder="مثال: شارع النصر، عمارة 15، الدور الثالث، بجوار مسجد..."
                  value={formData.address}
                  onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                  className="w-full px-4 py-3 text-xs sm:text-sm bg-[#fbf9f5] border border-[#e5ded3] rounded-xl focus:outline-none focus:border-[#13382c]"
                />
              </div>

              {/* Delivery Notes */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-[#596b60]">
                  ملاحظات لمندوب الشحن (اختياري)
                </label>
                <input
                  type="text"
                  placeholder="مثال: يرجى الاتصال قبل الوصول بنصف ساعة"
                  value={formData.notes}
                  onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                  className="w-full px-4 py-2.5 text-xs bg-[#fbf9f5] border border-[#e5ded3] rounded-xl focus:outline-none focus:border-[#13382c]"
                />
              </div>
            </div>

            {/* Payment Methods */}
            <div className="pt-4 space-y-3">
              <h2 className="text-base font-extrabold text-[#13382c] flex items-center gap-2 border-b border-[#f4efe6] pb-3">
                <span className="w-6 h-6 rounded-full bg-[#13382c] text-white text-xs flex items-center justify-center font-bold">2</span>
                <span>طريقة الدفع</span>
              </h2>

              <div className="space-y-2">
                <label className="flex items-center justify-between p-4 rounded-2xl border-2 border-[#13382c] bg-[#eef5f1] cursor-pointer">
                  <div className="flex items-center gap-3">
                    <input
                      type="radio"
                      name="payment"
                      checked={formData.paymentMethod === 'cod'}
                      onChange={() => setFormData({ ...formData, paymentMethod: 'cod' })}
                      className="w-4 h-4 text-[#13382c]"
                    />
                    <div>
                      <div className="text-xs sm:text-sm font-bold text-[#13382c] flex items-center gap-2">
                        <Banknote className="w-4 h-4 text-emerald-700" />
                        <span>الدفع نقداً عند الاستلام (مع المعاينة الكاملة)</span>
                      </div>
                      <p className="text-[11px] text-[#596b60]">
                        ادفعي بعد استلام ومعاينة المنتجات والتأكد من أصلية العبوات بنسبة 100%
                      </p>
                    </div>
                  </div>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-[#13382c] text-white">
                    الأكثر اختياراً
                  </span>
                </label>

                <label className="flex items-center justify-between p-4 rounded-2xl border border-[#e5ded3] bg-[#fbf9f5] hover:bg-[#f4efe6] cursor-pointer">
                  <div className="flex items-center gap-3">
                    <input
                      type="radio"
                      name="payment"
                      checked={formData.paymentMethod === 'card'}
                      onChange={() => setFormData({ ...formData, paymentMethod: 'card' })}
                      className="w-4 h-4 text-[#13382c]"
                    />
                    <div>
                      <div className="text-xs sm:text-sm font-bold text-[#13382c] flex items-center gap-2">
                        <CreditCard className="w-4 h-4 text-[#c49d68]" />
                        <span>بطاقة بنكية عبر Paymob</span>
                      </div>
                      <p className="text-[11px] text-[#596b60]">
                        بعد تأكيد الطلب سيتم تحويلك لصفحة الدفع الآمنة (بدون تضمين iframe)
                      </p>
                    </div>
                  </div>
                </label>
              </div>
            </div>

          </div>

          {/* Order Summary & Submit (Col-12 on mobile, Col-5 on desktop) */}
          <div className="lg:col-span-5 bg-white rounded-3xl border border-[#e5ded3] p-6 sm:p-8 shadow-sm space-y-6">
            
            <h2 className="text-base font-extrabold text-[#13382c] border-b border-[#f4efe6] pb-3">
              مراجعة المنتجات ({items.length})
            </h2>

            {/* Items Mini List */}
            <div className="space-y-3 max-h-60 overflow-y-auto pr-1">
              {items.map((item) => (
                <div key={item.id} className="flex items-center gap-3 pb-3 border-b border-[#f4efe6]">
                  <div className="relative w-14 h-14 rounded-xl overflow-hidden bg-[#fbf9f5] border border-[#e5ded3] shrink-0">
                    <Image
                      src={item.image}
                      alt={item.name}
                      fill
                      sizes="56px"
                      className="object-cover"
                    />
                  </div>
                  <div className="flex-1 min-w-0">
                    <h4 className="text-xs font-bold text-[#13382c] truncate">{item.name}</h4>
                    <span className="text-[11px] text-[#596b60]">الكمية: {item.quantity}</span>
                  </div>
                  <span className="text-xs font-extrabold text-[#13382c]">
                    {formatPrice(item.price * item.quantity)}
                  </span>
                </div>
              ))}
            </div>

            {/* Price Breakdown — server preview / cart pricing only */}
            <div className="space-y-2 text-xs text-[#596b60]">
              <div className="flex items-center justify-between">
                <span>المجموع الفرعي:</span>
                <span className="font-bold text-[#1a241f]">{formatPrice(display.subtotal)}</span>
              </div>
              {display.discountTotal > 0 && (
                <div className="flex items-center justify-between text-emerald-700 font-bold">
                  <span>الخصم:</span>
                  <span>- {formatPrice(display.discountTotal)}</span>
                </div>
              )}
              <div className="flex items-center justify-between">
                <span>تكلفة الشحن:</span>
                <span className="font-bold text-[#1a241f]">
                  {display.shipping === 0 ? <span className="text-emerald-700">مجاني 🎉</span> : formatPrice(display.shipping)}
                </span>
              </div>
              {previewError && (
                <p className="text-[11px] text-amber-700 font-bold">{previewError}</p>
              )}
              {zonesError && (
                <p className="text-[11px] text-red-600 font-bold">{zonesError}</p>
              )}
            </div>

            {/* Total */}
            <div className="border-t border-[#e5ded3] pt-4 flex items-center justify-between">
              <span className="text-sm font-bold text-[#13382c]">الإجمالي المطلوب سداده:</span>
              <span className="text-xl font-black text-[#13382c]">
                {formatPrice(display.total)}
              </span>
            </div>

            {checkoutStockError && (
              <p className="text-xs font-bold text-red-600 bg-red-50 border border-red-100 rounded-xl p-3" role="alert">
                {checkoutStockError}
              </p>
            )}

            {/* Submit / Confirm Button */}
            <button
              type="submit"
              disabled={isSubmitting || !preview || !!zonesError || zones.length === 0}
              className="w-full py-4 px-4 rounded-2xl bg-[#13382c] hover:bg-[#1c4e3e] text-white font-black text-sm text-center shadow-xl hover:shadow-2xl transition-all flex items-center justify-center gap-2 disabled:opacity-70 cursor-pointer group"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-[#c49d68]" />
                  <span>جاري تسجيل وتأكيد الطلب بأمان...</span>
                </>
              ) : (
                <>
                  <span>
                    {formData.paymentMethod === 'card'
                      ? 'تأكيد والدفع بالبطاقة'
                      : isAuthenticated
                        ? 'تأكيد الطلب الآن (الدفع عند الاستلام)'
                        : 'متابعة وتأكيد الطلب والدفع'}
                  </span>
                  <ArrowLeft className="w-4 h-4 group-hover:-translate-x-1 transition" />
                </>
              )}
            </button>

            {/* Safety & Customer Preservation Guarantee */}
            <div className="p-4 rounded-2xl bg-[#fbf9f5] border border-[#e5ded3] space-y-2 text-[11px] text-[#596b60]">
              <div className="flex items-center gap-1.5 font-bold text-[#13382c]">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                <span>طلبكِ محمي ومضمون 100% مع الحفاظ التام لبياناتك</span>
              </div>
              <p>
                لا تدفعي أي مبلغ حتى يصلكِ المندوب، وتفتحي الشحنة بنفسك وتتأكدي من كل منتج واستلام الفاتورة الرسمية المعتمدة.
              </p>
            </div>

          </div>

        </form>

      </div>
    </div>
  );
}
