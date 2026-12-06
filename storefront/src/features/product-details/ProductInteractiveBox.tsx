'use client';

import React, { useState } from 'react';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { Product, ProductVariant } from '@/types';
import { useCart } from '@/providers/CartProvider';
import { useRealtimeCatalog } from '@/providers/RealtimeSyncProvider';
import { formatPrice } from '@/lib/utils';
import { 
  ShoppingBag, 
  Check, 
  Minus, 
  Plus, 
  Truck, 
  ShieldCheck, 
  RotateCcw, 
  Sparkles, 
  Flame, 
  ArrowLeft,
  MessageSquare
} from 'lucide-react';

interface ProductInteractiveBoxProps {
  product: Product;
}

export function ProductInteractiveBox({ product: initialProduct }: ProductInteractiveBoxProps) {
  const router = useRouter();
  const { addItem } = useCart();
  const { getLiveProduct } = useRealtimeCatalog();
  const product = getLiveProduct(initialProduct);
  
  const fallbackImg = '/luxury_minimalist_amber_and_frosted_glass_pump_bottle_cosmetic_skincare_facial.webp';
  const defaultImage = (Array.isArray(product.images) && product.images[0]) || product.thumbnail || fallbackImg;
  const [selectedImage, setSelectedImage] = useState(defaultImage);

  React.useEffect(() => {
    queueMicrotask(() => setSelectedImage(defaultImage));
  }, [defaultImage]);
  const [selectedVariant, setSelectedVariant] = useState<ProductVariant>(
    (Array.isArray(product.variants) && product.variants[0]) || {
      id: 'default',
      name: 'الحجم القياسي',
      sku: 'SKU-DEF',
      price: product.price,
      originalPrice: product.originalPrice,
      inStock: true,
      stockCount: 10,
    }
  );
  const [quantity, setQuantity] = useState(1);
  const [isAdded, setIsAdded] = useState(false);
  const [activeTab, setActiveTab] = useState<'details' | 'ingredients' | 'howToUse' | 'benefits'>('details');

  const currentPrice = selectedVariant.price;
  const currentOriginalPrice = selectedVariant.originalPrice;
  const discount = currentOriginalPrice && currentOriginalPrice > currentPrice
    ? Math.round(((currentOriginalPrice - currentPrice) / currentOriginalPrice) * 100)
    : 0;

  const soldOut =
    product.inStock === false ||
    (typeof product.stockCount === 'number' && product.stockCount <= 0);

  const handleAddToCart = () => {
    if (soldOut) return;
    addItem(product, selectedVariant, quantity);
    setIsAdded(true);
    setTimeout(() => setIsAdded(false), 2000);
  };

  const handleBuyNow = () => {
    if (soldOut) return;
    addItem(product, selectedVariant, quantity);
    router.push('/checkout');
  };

  return (
    <div className="space-y-12">
      {/* 
        Top Section: 
        - Mobile: col-12 (grid-cols-1)
        - Laptop/Desktop: lg:grid-cols-12
      */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14">
        
        {/* Media / Gallery Column (Col-12 mobile, Col-6 desktop) */}
        <div className="lg:col-span-6 space-y-4">
          <div className="relative w-full aspect-square rounded-3xl overflow-hidden bg-white border border-[#e5ded3] shadow-md">
            <Image
              src={selectedImage}
              alt={product.name}
              fill
              sizes="(max-width: 768px) 100vw, 550px"
              priority
              onError={() => setSelectedImage(fallbackImg)}
              className="object-cover object-center transition-all duration-300"
            />
            {product.badge && (
              <span className="absolute top-4 right-4 px-3 py-1.5 rounded-full text-xs font-black bg-[#13382c] text-white shadow-md">
                {product.badge}
              </span>
            )}
            {product.isNatural && (
              <span className="absolute top-4 left-4 px-3 py-1.5 rounded-full text-xs font-black bg-[#c49d68] text-white shadow-md flex items-center gap-1">
                <Sparkles className="w-3.5 h-3.5" />
                طبيعي 100%
              </span>
            )}
          </div>

          {/* Thumbnail Strip */}
          {Array.isArray(product.images) && product.images.length > 1 && (
            <div className="flex items-center gap-3 overflow-x-auto pb-2">
              {product.images.map((img, idx) => (
                <button
                  key={idx}
                  onClick={() => setSelectedImage(img)}
                  className={`relative w-20 h-20 rounded-xl overflow-hidden shrink-0 border-2 transition-all cursor-pointer ${
                    selectedImage === img
                      ? 'border-[#13382c] ring-2 ring-[#13382c]/20'
                      : 'border-[#e5ded3] opacity-70 hover:opacity-100'
                  }`}
                  aria-label={`عرض الصورة ${idx + 1}`}
                >
                  <Image
                    src={img}
                    alt={`${product.name} ${idx + 1}`}
                    fill
                    sizes="80px"
                    className="object-cover"
                  />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Buy Box Column (Col-12 mobile, Col-6 desktop) */}
        <div className="lg:col-span-6 space-y-6">
          
          <div className="space-y-2">
            <span className="text-xs font-bold text-[#c49d68]">
              {product.categoryName}
            </span>
            <h1 className="text-2xl sm:text-3xl font-black text-[#13382c] leading-tight">
              {product.name}
            </h1>
            {product.subName && (
              <p className="text-xs sm:text-sm text-[#596b60] font-medium">
                {product.subName}
              </p>
            )}
          </div>

          {/* Urgency Stock Pill */}
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-bold">
            <Flame className="w-4 h-4 text-amber-600 animate-pulse" />
            <span>طلب عالي: متبقي {product.stockCount} عبوات فقط في المخزون الحالي</span>
          </div>

          {/* Pricing */}
          <div className="p-4 rounded-2xl bg-[#eef5f1] border border-[#d8e6de] flex items-center justify-between">
            <div className="space-y-0.5">
              <span className="text-xs text-[#596b60]">السعر الحالي:</span>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl sm:text-3xl font-black text-[#13382c]">
                  {formatPrice(currentPrice)}
                </span>
                {currentOriginalPrice && (
                  <span className="text-sm text-neutral-400 line-through">
                    {formatPrice(currentOriginalPrice)}
                  </span>
                )}
              </div>
            </div>

            {discount > 0 && (
              <span className="px-3 py-1.5 rounded-full bg-[#c49d68] text-white text-xs font-black shadow-sm">
                توفير {discount}% اليوم
              </span>
            )}
          </div>

          {/* Variants Selector */}
          {product.variants.length > 1 && (
            <div className="space-y-2">
              <label className="text-xs font-bold text-[#13382c] block">
                اختر الباقة / الحجم المناسب:
              </label>
              <div className="grid grid-cols-1 gap-2">
                {product.variants.map((v) => {
                  const isSelected = selectedVariant.id === v.id;
                  return (
                    <button
                      key={v.id}
                      onClick={() => setSelectedVariant(v)}
                      className={`p-3 rounded-xl border text-right transition-all flex items-center justify-between cursor-pointer ${
                        isSelected
                          ? 'border-[#13382c] bg-white shadow-sm ring-1 ring-[#13382c]'
                          : 'border-[#e5ded3] bg-[#fbf9f5] hover:bg-[#f4efe6]'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <div
                          className={`w-4 h-4 rounded-full border-2 flex items-center justify-center ${
                            isSelected ? 'border-[#13382c]' : 'border-neutral-300'
                          }`}
                        >
                          {isSelected && <div className="w-2 h-2 rounded-full bg-[#13382c]" />}
                        </div>
                        <span className="text-xs font-bold text-[#13382c]">{v.name}</span>
                      </div>
                      <span className="text-xs font-black text-[#13382c]">
                        {formatPrice(v.price)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Quantity & Actions */}
          <div className="space-y-3 pt-2">
            <div className="flex items-center gap-3">
              <span className="text-xs font-bold text-[#13382c]">الكمية:</span>
              <div className="flex items-center border border-[#e5ded3] rounded-xl bg-white overflow-hidden shadow-xs">
                <button
                  onClick={() => setQuantity(Math.max(1, quantity - 1))}
                  className="w-9 h-9 flex items-center justify-center hover:bg-[#f4efe6] text-neutral-600 transition"
                  aria-label="تقليل الكمية"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <span className="w-10 text-center text-sm font-bold text-[#13382c]">
                  {quantity}
                </span>
                <button
                  onClick={() => setQuantity(quantity + 1)}
                  className="w-9 h-9 flex items-center justify-center hover:bg-[#f4efe6] text-neutral-600 transition"
                  aria-label="زيادة الكمية"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {soldOut ? (
              <div
                className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-black text-red-800"
                data-testid="sold-out-badge"
              >
                نفد من المخزون — غير متوفر حالياً
              </div>
            ) : null}

            {/* Buttons */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <button
                onClick={handleAddToCart}
                disabled={soldOut}
                aria-disabled={soldOut}
                className={`w-full py-4 px-4 rounded-2xl font-black text-sm flex items-center justify-center gap-2 transition-all shadow-md ${
                  soldOut
                    ? 'bg-neutral-200 text-neutral-500 cursor-not-allowed'
                    : isAdded
                      ? 'bg-emerald-600 text-white cursor-pointer'
                      : 'bg-[#13382c] hover:bg-[#1c4e3e] text-white hover:shadow-lg cursor-pointer'
                }`}
              >
                {soldOut ? (
                  <span>غير متوفر</span>
                ) : isAdded ? (
                  <>
                    <Check className="w-5 h-5" />
                    <span>تمت الإضافة للسلة بنجاح</span>
                  </>
                ) : (
                  <>
                    <ShoppingBag className="w-5 h-5 text-[#c49d68]" />
                    <span>أضف إلى السلة</span>
                  </>
                )}
              </button>

              <button
                onClick={handleBuyNow}
                disabled={soldOut}
                aria-disabled={soldOut}
                className={`w-full py-4 px-4 rounded-2xl font-black text-sm shadow-md transition-all flex items-center justify-center gap-2 ${
                  soldOut
                    ? 'bg-neutral-200 text-neutral-500 cursor-not-allowed'
                    : 'bg-[#c49d68] hover:bg-[#b08852] text-[#0a2119] hover:shadow-lg cursor-pointer'
                }`}
              >
                <span>{soldOut ? 'نفد من المخزون' : 'شراء سريع الآن (الدفع عند الاستلام)'}</span>
                {!soldOut ? <ArrowLeft className="w-4 h-4" /> : null}
              </button>
            </div>
          </div>

          {/* Guarantees Box */}
          <div className="p-4 rounded-2xl bg-white border border-[#e5ded3] space-y-2.5 text-xs text-[#596b60]">
            <div className="flex items-center gap-2 text-[#13382c] font-bold">
              <Truck className="w-4 h-4 text-[#c49d68]" />
              <span>توصيل سريع لباب منزلك خلال 24 إلى 48 ساعة</span>
            </div>
            <div className="flex items-center gap-2 text-[#13382c] font-bold">
              <ShieldCheck className="w-4 h-4 text-[#c49d68]" />
              <span>دفع عند الاستلام مع إمكانية فتح الشحنة والمعاينة</span>
            </div>
            <div className="flex items-center gap-2 text-[#13382c] font-bold">
              <RotateCcw className="w-4 h-4 text-[#c49d68]" />
              <span>ضمان استرجاع أو استبدال كامل خلال 14 يوماً</span>
            </div>
          </div>

          {/* WhatsApp Direct Question */}
          <div className="pt-1">
            <a
              href={`https://wa.me/201000000000?text=${encodeURIComponent(`مرحباً، لدي استفسار طبي بخصوص منتج: ${product.name}`)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold border border-emerald-200 transition"
            >
              <MessageSquare className="w-4 h-4 text-emerald-600" />
              <span>لديكِ سؤال؟ استشيري الصيدلي مباشرة عبر واتساب</span>
            </a>
          </div>

        </div>

      </div>

      {/* 
        Bottom Section: Tabbed Specifications
        (Details, Ingredients, How to Use, Benefits)
      */}
      <div className="bg-white rounded-3xl border border-[#e5ded3] p-6 sm:p-8 shadow-sm">
        
        {/* Tabs Headers */}
        <div className="flex items-center gap-2 border-b border-[#e5ded3] pb-4 overflow-x-auto scrollbar-none">
          <button
            onClick={() => setActiveTab('details')}
            className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap transition cursor-pointer ${
              activeTab === 'details'
                ? 'bg-[#13382c] text-white shadow-xs'
                : 'text-[#596b60] hover:bg-[#f4efe6]'
            }`}
          >
            تفاصيل ووصف المنتج
          </button>
          
          <button
            onClick={() => setActiveTab('ingredients')}
            className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap transition cursor-pointer ${
              activeTab === 'ingredients'
                ? 'bg-[#13382c] text-white shadow-xs'
                : 'text-[#596b60] hover:bg-[#f4efe6]'
            }`}
          >
            المكونات الفعالة ({product.ingredients.length})
          </button>

          <button
            onClick={() => setActiveTab('howToUse')}
            className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap transition cursor-pointer ${
              activeTab === 'howToUse'
                ? 'bg-[#13382c] text-white shadow-xs'
                : 'text-[#596b60] hover:bg-[#f4efe6]'
            }`}
          >
            طريقة الاستخدام المثالية
          </button>

          <button
            onClick={() => setActiveTab('benefits')}
            className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap transition cursor-pointer ${
              activeTab === 'benefits'
                ? 'bg-[#13382c] text-white shadow-xs'
                : 'text-[#596b60] hover:bg-[#f4efe6]'
            }`}
          >
            الفوائد والنتائج السريرية
          </button>
        </div>

        {/* Tab Content */}
        <div className="pt-6">
          {activeTab === 'details' && (
            <div className="space-y-4 text-xs sm:text-sm text-[#596b60] leading-relaxed">
              <p>{product.description}</p>
              <div className="p-4 rounded-2xl bg-[#fbf9f5] border border-[#e5ded3] text-[#13382c] font-bold">
                حجم العبوة: {product.volumeOrWeight || 'عبوة طبية قياسية'} • بلد المنشأ: جمهورية مصر العربية بتصريح ترخيص معتمد
              </div>
            </div>
          )}

          {activeTab === 'ingredients' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {(Array.isArray(product.ingredients) ? product.ingredients : []).map((ing, i) => (
                <div key={i} className="flex items-center gap-2 p-3 rounded-xl bg-[#fbf9f5] border border-[#e5ded3] text-xs font-bold text-[#13382c]">
                  <Sparkles className="w-4 h-4 text-[#c49d68] shrink-0" />
                  <span>{ing}</span>
                </div>
              ))}
            </div>
          )}

          {activeTab === 'howToUse' && (
            <div className="space-y-3">
              {(Array.isArray(product.howToUse) ? product.howToUse : []).map((step, i) => (
                <div key={i} className="flex items-start gap-3 p-3 rounded-xl bg-[#fbf9f5] border border-[#e5ded3]">
                  <span className="w-6 h-6 rounded-full bg-[#13382c] text-white text-xs font-bold flex items-center justify-center shrink-0">
                    {i + 1}
                  </span>
                  <p className="text-xs sm:text-sm text-[#1a241f] leading-relaxed font-medium">
                    {step}
                  </p>
                </div>
              ))}
            </div>
          )}

          {activeTab === 'benefits' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {(Array.isArray(product.benefits) ? product.benefits : []).map((b, i) => (
                <div key={i} className="flex items-start gap-2.5 p-3 rounded-xl bg-[#eef5f1] border border-[#d8e6de] text-xs sm:text-sm text-[#13382c] font-bold">
                  <Check className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span>{b}</span>
                </div>
              ))}
            </div>
          )}
        </div>

      </div>

    </div>
  );
}
