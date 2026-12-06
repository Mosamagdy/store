'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { CheckCircle2, Loader2, XCircle, RefreshCw, Clock } from 'lucide-react';
import { paymentsService, ApiRequestError } from '@/lib/api';
import {
  clearPendingPayment,
  readPendingPayment,
  type PendingPayment,
} from '@/lib/payments/pending-payment';

type UiPhase =
  | 'loading'
  | 'paid'
  | 'pending'
  | 'failed'
  | 'expired'
  | 'error';

const POLL_MS = 2500;
const MAX_POLLS = 48; // ~2 minutes

/**
 * Paymob redirection_url landing page (QA-0066).
 * Display-only: payment truth comes from GET /payments/paymob/status/:orderId,
 * never from redirect query params.
 */
export default function PaymentResultPage() {
  return (
    <Suspense
      fallback={
        <div className="py-24 text-center">
          <Loader2 className="w-10 h-10 animate-spin text-[#c49d68] mx-auto" />
        </div>
      }
    >
      <PaymentResultInner />
    </Suspense>
  );
}

function readInitialPending(search: URLSearchParams): PendingPayment | null {
  const stored = readPendingPayment();
  if (stored) return stored;
  const orderIdFromQuery = search.get('order') || search.get('orderId');
  if (!orderIdFromQuery) return null;
  return {
    orderId: orderIdFromQuery,
    orderNumber: search.get('orderNumber') || '',
    accessToken: search.get('accessToken') || search.get('claimToken') || null,
  };
}

function PaymentResultInner() {
  const search = useSearchParams();
  const [pending] = useState<PendingPayment | null>(() => readInitialPending(search));
  const [phase, setPhase] = useState<UiPhase>(() =>
    pending?.orderId ? 'loading' : 'error',
  );
  const [orderNumber, setOrderNumber] = useState(() => pending?.orderNumber ?? '');
  const [message, setMessage] = useState(() =>
    pending?.orderId
      ? ''
      : 'لا توجد جلسة دفع للمتابعة. ارجعي لإتمام الطلب من السلة.',
  );
  const [polls, setPolls] = useState(0);

  const pollOnce = useCallback(async (ctx: PendingPayment) => {
    try {
      const status = await paymentsService.getPaymobStatus(ctx.orderId, {
        accessToken: ctx.accessToken ?? undefined,
        claimToken: ctx.accessToken ?? undefined,
      });
      if (status.orderNumber) setOrderNumber(status.orderNumber);

      if (status.paymentStatus === 'PAID' || status.status === 'PREPARING') {
        clearPendingPayment();
        setPhase('paid');
        return 'done' as const;
      }
      if (status.status === 'CANCELLED') {
        clearPendingPayment();
        setPhase('expired');
        setMessage('انتهت مهلة الدفع أو أُلغي الطلب. يمكنك إعادة المحاولة من صفحة الطلب.');
        return 'done' as const;
      }

      const latest = status.payments?.[status.payments.length - 1];
      if (latest?.status === 'FAILED') {
        setPhase('failed');
        setMessage(
          latest.failureReason === 'PROVIDER_REPORTED_FAILURE'
            ? 'رفضت بوابة الدفع المحاولة. يمكنك إعادة المحاولة.'
            : 'تعذر إتمام الدفع. حاولي مرة أخرى.',
        );
        return 'done' as const;
      }

      setPhase('pending');
      return 'continue' as const;
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 404) {
        setPhase('error');
        setMessage('تعذر العثور على الطلب. تأكدي من الرابط أو سجّلي الدخول.');
        return 'done' as const;
      }
      setPhase('error');
      setMessage(err instanceof Error ? err.message : 'تعذر التحقق من حالة الدفع');
      return 'done' as const;
    }
  }, []);

  useEffect(() => {
    if (!pending?.orderId) return;

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let count = 0;

    const tick = async () => {
      if (cancelled) return;
      const result = await pollOnce(pending);
      count += 1;
      setPolls(count);
      if (result === 'done' || cancelled) return;
      if (count >= MAX_POLLS) {
        setPhase('pending');
        setMessage('ما زال الدفع قيد المعالجة. يمكنك تحديث الصفحة لاحقاً.');
        return;
      }
      timer = setTimeout(() => {
        void tick();
      }, POLL_MS);
    };

    void tick();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [pending, pollOnce]);

  const retryPayment = async () => {
    if (!pending?.orderId) return;
    setPhase('loading');
    setMessage('');
    try {
      const started = await paymentsService.createPaymobPayment({
        orderId: pending.orderId,
        accessToken: pending.accessToken ?? undefined,
        claimToken: pending.accessToken ?? undefined,
      });
      if (started.status !== 'STARTED' || !started.checkoutUrl) {
        setPhase('failed');
        setMessage(
          started.status === 'NOT_STARTED'
            ? started.message
            : 'تعذر إعادة بدء الدفع',
        );
        return;
      }
      window.location.assign(started.checkoutUrl);
    } catch (err) {
      setPhase('failed');
      setMessage(err instanceof Error ? err.message : 'تعذر إعادة بدء الدفع');
    }
  };

  return (
    <div className="py-16 sm:py-24 bg-[#fbf9f5] min-h-[60vh]">
      <div className="max-w-lg mx-auto px-4 text-center space-y-6">
        {phase === 'loading' || (phase === 'pending' && !message) ? (
          <div className="space-y-4">
            <Loader2 className="w-12 h-12 animate-spin text-[#c49d68] mx-auto" />
            <h1 className="text-xl font-black text-[#13382c]">جاري التحقق من الدفع…</h1>
            <p className="text-xs text-[#596b60]">
              لا نعتمد على صفحة العودة من البوابة — نقرأ حالة الطلب من الخادم
              {polls > 0 ? ` (محاولة ${polls})` : ''}.
            </p>
          </div>
        ) : null}

        {phase === 'paid' ? (
          <div className="space-y-4">
            <div className="w-20 h-20 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-12 h-12" />
            </div>
            <h1 className="text-2xl font-black text-[#13382c]">تم تأكيد الدفع بنجاح</h1>
            {orderNumber ? (
              <p className="text-sm font-extrabold text-[#13382c] bg-white py-2 px-4 rounded-xl border border-[#e5ded3] inline-block">
                رقم الطلب: {orderNumber}
              </p>
            ) : null}
            <Link
              href="/"
              className="inline-flex px-6 py-3 rounded-full bg-[#13382c] text-white text-xs font-bold"
            >
              العودة للرئيسية
            </Link>
          </div>
        ) : null}

        {phase === 'failed' || phase === 'expired' || phase === 'error' ? (
          <div className="space-y-4">
            <div className="w-20 h-20 rounded-full bg-red-50 text-red-600 flex items-center justify-center mx-auto">
              {phase === 'expired' ? <Clock className="w-12 h-12" /> : <XCircle className="w-12 h-12" />}
            </div>
            <h1 className="text-2xl font-black text-[#13382c]">
              {phase === 'expired' ? 'انتهت مهلة الدفع' : 'لم يكتمل الدفع'}
            </h1>
            {message ? <p className="text-sm text-[#596b60]">{message}</p> : null}
            {orderNumber ? (
              <p className="text-xs font-bold text-[#13382c]">طلب: {orderNumber}</p>
            ) : null}
            <div className="flex flex-col sm:flex-row gap-3 justify-center">
              {phase === 'failed' && pending?.orderId ? (
                <button
                  type="button"
                  onClick={() => void retryPayment()}
                  className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-full bg-[#13382c] text-white text-xs font-bold"
                >
                  <RefreshCw className="w-4 h-4" />
                  إعادة محاولة الدفع
                </button>
              ) : null}
              <Link
                href="/checkout"
                className="inline-flex px-6 py-3 rounded-full border border-[#e5ded3] bg-white text-[#13382c] text-xs font-bold"
              >
                العودة لإتمام الطلب
              </Link>
            </div>
          </div>
        ) : null}

        {phase === 'pending' && message ? (
          <div className="space-y-4">
            <Loader2 className="w-10 h-10 animate-spin text-[#c49d68] mx-auto" />
            <h1 className="text-xl font-black text-[#13382c]">الدفع قيد المعالجة</h1>
            <p className="text-sm text-[#596b60]">{message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-full bg-[#13382c] text-white text-xs font-bold"
            >
              <RefreshCw className="w-4 h-4" />
              تحديث الحالة
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
