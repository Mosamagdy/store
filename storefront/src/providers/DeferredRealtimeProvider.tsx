'use client';

import React, { useEffect, useState } from 'react';

/**
 * Mount RealtimeSyncProvider only after idle so its (heavy) module graph
 * and hydration stay off the LCP/TBT critical path. Context consumers see
 * the default no-op values until the real provider mounts.
 */
export function DeferredRealtimeProvider({ children }: { children: React.ReactNode }) {
  const [Provider, setProvider] = useState<React.ComponentType<{ children: React.ReactNode }> | null>(
    null,
  );

  useEffect(() => {
    let cancelled = false;
    let idleId: number | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const load = () => {
      void import('./RealtimeSyncProvider').then((mod) => {
        if (!cancelled) setProvider(() => mod.RealtimeSyncProvider);
      });
    };

    if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
      idleId = window.requestIdleCallback(load, { timeout: 3000 });
    } else {
      timer = setTimeout(load, 3000);
    }

    return () => {
      cancelled = true;
      if (idleId != null && 'cancelIdleCallback' in window) {
        window.cancelIdleCallback(idleId);
      }
      if (timer) clearTimeout(timer);
    };
  }, []);

  if (!Provider) return <>{children}</>;
  return <Provider>{children}</Provider>;
}
