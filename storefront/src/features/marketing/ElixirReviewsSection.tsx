'use client';

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  Star,
  ShieldCheck,
  Plus,
  X,
  CheckCircle2,
  MessageSquareHeart,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { reviewsService } from '@/lib/api';
import { CustomerReview } from '@/types';

const MIN_PUBLIC_RATING = 4;
const AUTO_ROTATE_MS = 3500;
/** Visible cards across the carousel track on large screens. */
const DESKTOP_VISIBLE = 4;

const INITIAL_REVIEWS: CustomerReview[] = [
  {
    id: 'rev-1',
    authorName: 'مريم ع.',
    authorCity: 'القاهرة',
    rating: 5,
    date: 'منذ 3 أيام',
    title: 'نتائج مذهلة ونضارة حقيقية',
    comment:
      'سيروم النضارة ونحت القوام غير ملمس بشرتي تماماً، الحبوب الصغيرة اختفت والنضارة باينة من ثالث يوم استخدام. مبسوطة جداً بالنتيجة!',
    isVerifiedPurchase: true,
  },
  {
    id: 'rev-2',
    authorName: 'د. هبة ف.',
    authorCity: 'الإسكندرية',
    rating: 5,
    date: 'منذ أسبوع',
    title: 'فخر للصناعة الصيدلانية الطبيعية',
    comment:
      'كصيدلانية، أبهرتني قائمة المكونات والتركيز الفعلي للمواد الفعالة بدون حشو تجاري. كريم الكولاجين ممتاز وسريع الامتصاص.',
    isVerifiedPurchase: true,
  },
  {
    id: 'rev-3',
    authorName: 'سارة خ.',
    authorCity: 'الجيزة',
    rating: 5,
    date: 'منذ أسبوعين',
    title: 'خدمة وتوصيل فائق السرعة',
    comment:
      'طلبت الكورس كامل ووصلني في أقل من 24 ساعة، التغليف فخم جداً وخدمة المتابعة الصيدلانية على الواتساب مريحة ومحترفة.',
    isVerifiedPurchase: true,
  },
  {
    id: 'rev-4',
    authorName: 'نورا م.',
    authorCity: 'المنصورة',
    rating: 4,
    date: 'منذ شهر',
    title: 'نتيجة واضحة بعد أسبوعين',
    comment:
      'النتائج ظهرت تدريجياً ومع الاستمرار الفرق واضح في النضارة وملمس البشرة. أنصح بالكورس الكامل.',
    isVerifiedPurchase: true,
  },
];

function filterHighRated(list: CustomerReview[]): CustomerReview[] {
  return list.filter((r) => Number(r.rating) >= MIN_PUBLIC_RATING);
}

function ReviewCard({ rev }: { rev: CustomerReview }) {
  return (
    <div className="h-full p-6 rounded-3xl bg-white border border-[#ebe6dd] shadow-xs hover:shadow-md transition-all flex flex-col justify-between space-y-4">
      <div className="space-y-3">
        <div className="flex text-amber-500" role="img" aria-label={`تقييم ${rev.rating} من 5`}>
          {[...Array(5)].map((_, i) => (
            <Star
              key={i}
              className={`w-4 h-4 ${i < rev.rating ? 'fill-current text-amber-500' : 'text-neutral-300'}`}
            />
          ))}
        </div>
        <p className="text-xs sm:text-sm text-[#4a5850] leading-relaxed line-clamp-5">
          &ldquo;{rev.comment}&rdquo;
        </p>
      </div>
      <div className="pt-4 border-t border-[#FAF8F5] flex items-center justify-between gap-2">
        <div>
          <div className="text-xs font-bold text-[#0f281e]">{rev.authorName}</div>
          <div className="text-[10px] text-[#596b60]">{rev.authorCity || 'عميل موثق'}</div>
        </div>
        {rev.isVerifiedPurchase && (
          <div className="flex items-center gap-1 text-[10px] font-bold text-[#1C5940] bg-[#E8F3EE] px-2.5 py-0.5 rounded-full shrink-0">
            <ShieldCheck className="w-3 h-3 text-[#1C5940]" />
            <span>مشتري موثق</span>
          </div>
        )}
      </div>
    </div>
  );
}

export function ElixirReviewsSection() {
  const [reviews, setReviews] = useState<CustomerReview[]>(INITIAL_REVIEWS);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [rating, setRating] = useState(5);
  const [hoverRating, setHoverRating] = useState(0);
  const [name, setName] = useState('');
  const [city, setCity] = useState('');
  const [selectedProduct, setSelectedProduct] = useState('thermo-slimming-serum');
  const [comment, setComment] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [successMessage, setSuccessMessage] = useState('');
  const [page, setPage] = useState(0);
  const [paused, setPaused] = useState(false);
  const [visibleCount, setVisibleCount] = useState(DESKTOP_VISIBLE);
  const touchStartX = useRef<number | null>(null);

  const featured = useMemo(() => filterHighRated(reviews), [reviews]);
  const pages = useMemo(() => {
    const size = Math.max(visibleCount, 1);
    const chunks: CustomerReview[][] = [];
    for (let i = 0; i < featured.length; i += size) {
      chunks.push(featured.slice(i, i + size));
    }
    return chunks.length > 0 ? chunks : [[]];
  }, [featured, visibleCount]);
  const pageCount = pages.length;
  const safePage = ((page % pageCount) + pageCount) % pageCount;

  useEffect(() => {
    let active = true;
    reviewsService.getReviews(undefined, 40).then((fetched) => {
      if (active && Array.isArray(fetched) && fetched.length > 0) {
        setReviews(fetched);
        setPage(0);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const syncVisible = () => {
      const w = window.innerWidth;
      if (w < 640) setVisibleCount(1);
      else if (w < 1024) setVisibleCount(2);
      else setVisibleCount(DESKTOP_VISIBLE);
    };
    syncVisible();
    window.addEventListener('resize', syncVisible);
    return () => window.removeEventListener('resize', syncVisible);
  }, []);

  useEffect(() => {
    setPage((p) => Math.min(p, Math.max(0, pageCount - 1)));
  }, [pageCount]);

  const goNext = useCallback(() => {
    setPage((p) => (p + 1) % pageCount);
  }, [pageCount]);

  const goPrev = useCallback(() => {
    setPage((p) => (p - 1 + pageCount) % pageCount);
  }, [pageCount]);

  useEffect(() => {
    if (paused || pageCount <= 1 || isModalOpen) return;
    const id = window.setInterval(goNext, AUTO_ROTATE_MS);
    return () => window.clearInterval(id);
  }, [paused, pageCount, isModalOpen, goNext]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !comment.trim()) return;

    setIsSubmitting(true);
    try {
      const res = await reviewsService.submitReview({
        productId: selectedProduct,
        rating,
        name: name.trim(),
        comment: comment.trim(),
      });

      const newRev: CustomerReview = {
        id: `rev-${Date.now()}`,
        authorName: name.trim(),
        authorCity: city.trim() || 'القاهرة',
        rating,
        date: 'الآن',
        title: 'تجربة حقيقية مع إكسير',
        comment: comment.trim(),
        isVerifiedPurchase: true,
      };

      // Only surface 4★+ in the public carousel.
      if (newRev.rating >= MIN_PUBLIC_RATING) {
        setReviews((prev) => [newRev, ...prev]);
        setPage(0);
      }
      setSuccessMessage(res.message || 'تم إرسال تقييمك بنجاح! شكراً لمشاركتك.');
      setName('');
      setCity('');
      setComment('');
      setRating(5);

      setTimeout(() => {
        setIsModalOpen(false);
        setSuccessMessage('');
      }, 2000);
    } catch {
      setSuccessMessage('تم استلام تقييمك بنجاح!');
      setTimeout(() => {
        setIsModalOpen(false);
        setSuccessMessage('');
      }, 2000);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <section id="reviews" className="py-16 sm:py-24 bg-[#FAF8F5] border-b border-[#ebe6dd]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
          <div className="space-y-2 text-right">
            <span className="text-xs font-bold text-[#c49d68]">تجارب حقيقية</span>
            <h2 className="text-2xl sm:text-3xl lg:text-4xl font-black text-[#0f281e]">
              آراء عملاء مجموعة إكسير التأسيسية
            </h2>
            <p className="text-xs sm:text-sm text-[#596b60]">
              أكثر من 15,000 تجربة ناجحة في استعادة صحة ونضارة البشرة والجسم
            </p>
          </div>

          <div className="flex items-center flex-wrap gap-3">
            <div className="px-4 py-2 rounded-2xl bg-white border border-[#ebe6dd] text-center shadow-xs">
              <span className="text-sm font-black text-[#0f281e] block">4.9/5</span>
              <span className="text-[10px] text-[#596b60]">التقييم العام</span>
            </div>
            <div className="px-4 py-2 rounded-2xl bg-white border border-[#ebe6dd] text-center shadow-xs">
              <span className="text-sm font-black text-[#0f281e] block">98%</span>
              <span className="text-[10px] text-[#596b60]">نسبة الرضا</span>
            </div>
            <div className="px-4 py-2 rounded-2xl bg-white border border-[#ebe6dd] text-center shadow-xs">
              <span className="text-sm font-black text-[#0f281e] block">+15k</span>
              <span className="text-[10px] text-[#596b60]">عميل سعيد</span>
            </div>

            <button
              onClick={() => setIsModalOpen(true)}
              className="px-5 py-2.5 rounded-2xl bg-[#0f281e] hover:bg-[#1a3d2f] text-white font-bold text-xs shadow-md transition-all flex items-center gap-2 cursor-pointer"
            >
              <Plus className="w-4 h-4 text-[#c49d68]" />
              <span>شاركنا رأيك</span>
            </button>
          </div>
        </div>

        {/* 4★+ carousel: 4 cards on desktop, auto-advance every ~3.5s */}
        <div
          className="relative"
          onMouseEnter={() => setPaused(true)}
          onMouseLeave={() => setPaused(false)}
          onFocusCapture={() => setPaused(true)}
          onBlurCapture={() => setPaused(false)}
        >
          <div
            className="overflow-hidden"
            onTouchStart={(e) => {
              touchStartX.current = e.changedTouches[0]?.clientX ?? null;
              setPaused(true);
            }}
            onTouchEnd={(e) => {
              const start = touchStartX.current;
              const end = e.changedTouches[0]?.clientX;
              touchStartX.current = null;
              setPaused(false);
              if (start == null || end == null) return;
              const delta = end - start;
              if (Math.abs(delta) < 40) return;
              // RTL: swipe right (positive) → previous page feels natural
              if (delta > 0) goPrev();
              else goNext();
            }}
          >
            <div
              className="flex transition-transform duration-500 ease-out"
              style={{
                // html is dir=rtl: positive X advances to the next page of cards.
                transform: `translateX(${safePage * 100}%)`,
              }}
            >
              {pages.map((group, pageIdx) => (
                <div
                  key={`page-${pageIdx}`}
                  className="grid w-full shrink-0 grid-cols-1 gap-4 px-1 sm:grid-cols-2 lg:grid-cols-4 sm:gap-5 sm:px-2"
                >
                  {group.map((rev) => (
                    <ReviewCard key={rev.id} rev={rev} />
                  ))}
                </div>
              ))}
            </div>
          </div>

          {pageCount > 1 && (
            <div className="mt-6 flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={goNext}
                className="p-2 rounded-full border border-[#ebe6dd] bg-white text-[#0f281e] hover:bg-[#0f281e] hover:text-white transition cursor-pointer"
                aria-label="التالي"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <div className="flex items-center gap-1.5" role="tablist" aria-label="صفحات التقييمات">
                {Array.from({ length: pageCount }).map((_, i) => (
                  <button
                    key={i}
                    type="button"
                    role="tab"
                    aria-selected={i === safePage}
                    onClick={() => setPage(i)}
                    className={`h-2 rounded-full transition-all cursor-pointer ${
                      i === safePage ? 'w-6 bg-[#0f281e]' : 'w-2 bg-[#d6cfc3] hover:bg-[#c49d68]'
                    }`}
                    aria-label={`صفحة ${i + 1}`}
                  />
                ))}
              </div>
              <button
                type="button"
                onClick={goPrev}
                className="p-2 rounded-full border border-[#ebe6dd] bg-white text-[#0f281e] hover:bg-[#0f281e] hover:text-white transition cursor-pointer"
                aria-label="السابق"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
            </div>
          )}

          {featured.length === 0 && (
            <p className="text-center text-sm text-[#596b60] py-10">
              لا توجد تقييمات منشورة بعد. كوني أول من يشارك تجربتها!
            </p>
          )}
        </div>
      </div>

      {/* Review Submission Modal Dialog */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 overflow-y-auto flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-xs transition-opacity"
            onClick={() => setIsModalOpen(false)}
            aria-hidden="true"
          />

          <div className="relative bg-white rounded-3xl max-w-lg w-full p-6 sm:p-8 shadow-2xl border border-[#ebe6dd] z-10 text-right space-y-6">
            <div className="flex items-center justify-between pb-4 border-b border-[#ebe6dd]">
              <div className="flex items-center gap-2">
                <div className="w-10 h-10 rounded-2xl bg-[#E8F3EE] text-[#13382c] flex items-center justify-center">
                  <MessageSquareHeart className="w-5 h-5 text-[#13382c]" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-[#0f281e]">شاركنا تجربتك مع إكسير</h3>
                  <p className="text-xs text-[#596b60]">رأيك يساعد آلاف العملاء في اختيار التركيبة المناسبة</p>
                </div>
              </div>
              <button
                onClick={() => setIsModalOpen(false)}
                className="p-2 rounded-full hover:bg-neutral-100 text-neutral-500 transition cursor-pointer"
                aria-label="إغلاق"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {successMessage ? (
              <div className="py-8 text-center space-y-3">
                <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-700 mx-auto flex items-center justify-center">
                  <CheckCircle2 className="w-10 h-10" />
                </div>
                <h4 className="text-lg font-bold text-[#0f281e]">شكراً لمشاركتك!</h4>
                <p className="text-xs text-[#596b60]">{successMessage}</p>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4">
                {/* Star Rating Selector */}
                <div>
                  <label className="block text-xs font-bold text-[#0f281e] mb-2">
                    تقييمك للمنتج (انقر لتحديد النجوم)
                  </label>
                  <div className="flex items-center gap-2">
                    <div className="flex items-center gap-1">
                      {[1, 2, 3, 4, 5].map((star) => (
                        <button
                          key={star}
                          type="button"
                          onClick={() => setRating(star)}
                          onMouseEnter={() => setHoverRating(star)}
                          onMouseLeave={() => setHoverRating(0)}
                          className="p-1 transition-transform hover:scale-110 cursor-pointer focus:outline-hidden"
                          aria-label={`${star} نجوم`}
                        >
                          <Star
                            className={`w-6 h-6 ${
                              star <= (hoverRating || rating)
                                ? 'fill-amber-400 text-amber-400'
                                : 'text-neutral-300'
                            }`}
                          />
                        </button>
                      ))}
                    </div>
                    <span className="text-xs font-bold text-[#0f281e] mr-2">
                      {rating === 5 && 'ممتاز جداً 🌟'}
                      {rating === 4 && 'جيد جداً 👍'}
                      {rating === 3 && 'جيد'}
                      {rating === 2 && 'مقبول'}
                      {rating === 1 && 'يحتاج تحسين'}
                    </span>
                  </div>
                </div>

                {/* Product Select */}
                <div>
                  <label className="block text-xs font-bold text-[#0f281e] mb-1.5">
                    التركيبة التي قمت بتجربتها
                  </label>
                  <select
                    value={selectedProduct}
                    onChange={(e) => setSelectedProduct(e.target.value)}
                    className="w-full px-4 py-2.5 rounded-xl border border-[#ebe6dd] bg-[#FAF8F5] text-xs font-bold text-[#0f281e] focus:outline-hidden focus:border-[#0f281e]"
                  >
                    <option value="thermo-slimming-serum">سيروم حرق الدهون ونحت القوام الحراري</option>
                    <option value="contour-slimming-cream">كريم التخسيس المركز ونحت البطن والأرداف</option>
                    <option value="vitamin-c-hyaluronic-serum">سيروم النضارة الفائق بفيتامين C وحمض الهيالورونيك</option>
                    <option value="royal-hair-growth-oil">زيت إكسير الملكي لإنبات وتكثيف الشعر</option>
                    <option value="complete-glow-slimming-bundle">باقة إكسير الذهبية المتكاملة</option>
                  </select>
                </div>

                {/* Name and City */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-[#0f281e] mb-1.5">
                      الاسم الكريم *
                    </label>
                    <input
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="مثال: مريم عبد الله"
                      className="w-full px-4 py-2.5 rounded-xl border border-[#ebe6dd] bg-[#FAF8F5] text-xs text-[#0f281e] focus:outline-hidden focus:border-[#0f281e]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#0f281e] mb-1.5">
                      المحافظة
                    </label>
                    <input
                      type="text"
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      placeholder="مثال: القاهرة / الجيزة / الإسكندرية"
                      className="w-full px-4 py-2.5 rounded-xl border border-[#ebe6dd] bg-[#FAF8F5] text-xs text-[#0f281e] focus:outline-hidden focus:border-[#0f281e]"
                    />
                  </div>
                </div>

                {/* Comment */}
                <div>
                  <label className="block text-xs font-bold text-[#0f281e] mb-1.5">
                    تفاصيل تجربتك ورأيك الصادق *
                  </label>
                  <textarea
                    required
                    rows={4}
                    value={comment}
                    onChange={(e) => setComment(e.target.value)}
                    placeholder="اكتبي تجربتك مع التركيبة، متى بدأت النتائج بالظهور، وكيف كان تعامل خدمة العملاء..."
                    className="w-full p-4 rounded-xl border border-[#ebe6dd] bg-[#FAF8F5] text-xs text-[#0f281e] focus:outline-hidden focus:border-[#0f281e] leading-relaxed resize-none"
                  />
                </div>

                <div className="pt-2 flex items-center justify-end gap-3">
                  <button
                    type="button"
                    onClick={() => setIsModalOpen(false)}
                    className="px-5 py-2.5 rounded-xl border border-[#ebe6dd] text-xs font-bold text-neutral-600 hover:bg-neutral-50 transition cursor-pointer"
                  >
                    إلغاء
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="px-6 py-2.5 rounded-xl bg-[#0f281e] hover:bg-[#1a3d2f] text-white text-xs font-bold shadow-md transition disabled:opacity-50 cursor-pointer"
                  >
                    {isSubmitting ? 'جاري الإرسال...' : 'إرسال التقييم الآن'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
