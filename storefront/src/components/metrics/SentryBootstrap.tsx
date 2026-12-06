'use client';

import { useEffect } from 'react';

/** QA-0015: start browser Sentry after hydration. No-op when the DSN is unset. */
export function SentryBootstrap() {
  useEffect(() => {
    const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN?.trim();
    if (!dsn) return;
    void import('@/lib/sentry-client').then((mod) => mod.initClientSentry());
  }, []);
  return null;
}
