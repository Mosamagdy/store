'use client';

import { Suspense, useEffect } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';

/**
 * Local mock gateway page (PAYMENT_PROVIDER=mock).
 * Simulates hosted checkout then returns to /payment/result for polling.
 */
export default function MockCheckoutPage() {
  return (
    <Suspense fallback={<div className="py-24 text-center text-sm">…</div>}>
      <MockCheckoutInner />
    </Suspense>
  );
}

function MockCheckoutInner() {
  const search = useSearchParams();
  const router = useRouter();
  const orderId = search.get('order') || '';

  useEffect(() => {
    const t = setTimeout(() => {
      const q = new URLSearchParams();
      if (orderId) q.set('order', orderId);
      router.replace(`/payment/result?${q.toString()}`);
    }, 800);
    return () => clearTimeout(t);
  }, [orderId, router]);

  return (
    <div className="py-24 text-center bg-[#fbf9f5] min-h-[50vh]">
      <p className="text-sm font-bold text-[#13382c]">محاكاة بوابة الدفع…</p>
      <p className="text-xs text-[#596b60] mt-2">سيتم تحويلك لصفحة النتيجة</p>
    </div>
  );
}
