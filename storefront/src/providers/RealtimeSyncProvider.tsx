'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { usePathname, useRouter } from 'next/navigation';
import type { Product } from '@/types';
import { catalogService } from '@/lib/api';

type StockStatus = 'in_stock' | 'low_stock' | 'out_of_stock';

interface LivePatch {
  priceCents?: number;
  stockStatus?: StockStatus;
  stockLeft?: number | null;
  availableQuantity?: number;
  inStock?: boolean;
  removed?: boolean;
  status?: string;
}

export interface LiveStockIssue {
  productId: string;
  requested: number;
  available: number;
  soldOut: boolean;
}

interface RealtimeCatalogContextType {
  liveProductsMap: Record<string, Product>;
  liveProductsBySlug: Record<string, Product>;
  getLiveProduct: (initial: Product) => Product;
  getLiveProductsList: (initialList: Product[]) => Product[];
  getCartStockIssue: (productId: string, requestedQty: number) => LiveStockIssue | null;
  refreshNow: () => Promise<void>;
  catalogVersion: number;
}

const RealtimeCatalogContext = createContext<RealtimeCatalogContextType>({
  liveProductsMap: {},
  liveProductsBySlug: {},
  getLiveProduct: (initial) => initial,
  getLiveProductsList: (initialList) => initialList,
  getCartStockIssue: () => null,
  refreshNow: async () => {},
  catalogVersion: 0,
});

export function useRealtimeCatalog() {
  return useContext(RealtimeCatalogContext);
}

const LIVE_ROUTES =
  /^\/($|products(\/|$)|cart(\/|$)|checkout(\/|$)|categories(\/|$)|search(\/|$)|orders(\/|$))/;

function streamBase(): string | null {
  const api = process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, '');
  if (!api) return null;
  try {
    const u = new URL(api.includes('://') ? api : `http://${api}`);
    const base = api.replace(/\/api\/v1\/?$/, '');
    return `${base || u.origin}/api/v1/stream`;
  } catch {
    return `${api.replace(/\/api\/v1\/?$/, '')}/api/v1/stream`;
  }
}

function streamUrl(): string | null {
  const base = streamBase();
  return base ? `${base}/catalog` : null;
}

function streamCapacityUrl(): string | null {
  const base = streamBase();
  return base ? `${base}/catalog/capacity` : null;
}

/**
 * Parse SSE message data. Backend named events send the bare payload as `data`
 * (Angular admin wraps with the event name). Also accept `{ type, payload }`.
 */
export function parseCatalogSseData(
  eventName: string,
  rawData: string,
): { type: string; payload: Record<string, unknown> } | null {
  try {
    const parsed = JSON.parse(rawData) as Record<string, unknown>;
    if (
      parsed &&
      typeof parsed === 'object' &&
      typeof parsed.type === 'string' &&
      parsed.payload &&
      typeof parsed.payload === 'object'
    ) {
      return {
        type: parsed.type,
        payload: parsed.payload as Record<string, unknown>,
      };
    }
    const type = eventName && eventName !== 'message' ? eventName : String(parsed.type ?? '');
    if (!type) return null;
    return { type, payload: parsed };
  } catch {
    return null;
  }
}

function priceCentsFromPayload(payload: Record<string, unknown>): number | undefined {
  if (typeof payload.priceCents === 'number') return payload.priceCents;
  if (typeof payload.basePriceCents === 'number') return payload.basePriceCents;
  return undefined;
}

function applyPatch(product: Product, patch: LivePatch): Product {
  if (patch.removed) {
    return { ...product, inStock: false, stockCount: 0 };
  }
  const stockCount =
    patch.availableQuantity ??
    (typeof patch.stockLeft === 'number' ? patch.stockLeft : undefined);
  return {
    ...product,
    ...(patch.priceCents != null ? { price: patch.priceCents / 100 } : {}),
    ...(patch.inStock != null ? { inStock: patch.inStock } : {}),
    ...(stockCount != null
      ? { stockCount, inStock: stockCount > 0 && patch.inStock !== false }
      : {}),
  };
}

/**
 * SSE-first catalogue sync. Falls back to /products/sync every 30s after 3
 * consecutive SSE failures. Connection opens only on catalogue/cart/checkout
 * routes and closes while the tab is hidden.
 *
 * Delta patches update price/stock on already-rendered cards. Membership changes
 * (create, archive, delete, category/filter-affecting updates) trigger a
 * debounced router.refresh() so SSR lists pick up new/removed rows.
 */
export function RealtimeSyncProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || '/';
  const router = useRouter();
  const needsLive = LIVE_ROUTES.test(pathname);
  const onListSurface =
    pathname === '/' ||
    pathname === '/products' ||
    pathname.startsWith('/categories') ||
    pathname.startsWith('/search');

  const [patchesById, setPatchesById] = useState<Record<string, LivePatch>>({});
  const [removedIds, setRemovedIds] = useState<Record<string, true>>({});
  const [injectedById, setInjectedById] = useState<Record<string, Product>>({});
  const [catalogVersion, setCatalogVersion] = useState(0);

  const lastVersionRef = useRef<number | null>(null);
  const sseFailRef = useRef(0);
  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const esRef = useRef<EventSource | null>(null);
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const knownIdsRef = useRef<Set<string>>(new Set());
  const inflightInjectRef = useRef<Set<string>>(new Set());
  /** One soft refresh after SSE connects to catch PF-0002 deferral-window mutations. */
  const connectResyncDoneRef = useRef(false);

  const scheduleListRefresh = useCallback(() => {
    if (!onListSurface && !needsLive) return;
    if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
    // Coalesce membership/list updates (≥ 300 ms).
    refreshTimerRef.current = setTimeout(() => {
      refreshTimerRef.current = null;
      router.refresh();
    }, 800);
  }, [needsLive, onListSurface, router]);

  /** Targeted fetch for a newly LIVE slug so lists update even under popular/limit windows. */
  const injectBySlug = useCallback(
    async (id: string, slug: string) => {
      if (!slug || inflightInjectRef.current.has(id)) return;
      inflightInjectRef.current.add(id);
      try {
        const detail = await catalogService.getProductDetail(slug);
        if (detail.kind === 'ok' && detail.product) {
          knownIdsRef.current.add(id);
          setInjectedById((m) => ({ ...m, [id]: detail.product as Product }));
          setRemovedIds((m) => {
            if (!m[id]) return m;
            const next = { ...m };
            delete next[id];
            return next;
          });
          return;
        }
        // 404/gone/throttle → ask RSC for the visible query.
        scheduleListRefresh();
      } catch {
        scheduleListRefresh();
      } finally {
        inflightInjectRef.current.delete(id);
      }
    },
    [scheduleListRefresh],
  );

  const applyEvent = useCallback(
    (raw: MessageEvent) => {
      const parsed = parseCatalogSseData(raw.type, String(raw.data));
      if (!parsed) return;
      const { type, payload } = parsed;

      if (type === 'resync') {
        if (!connectResyncDoneRef.current) {
          connectResyncDoneRef.current = true;
          scheduleListRefresh();
        }
        return;
      }

      if (type === 'catalog.version' && typeof payload.version === 'number') {
        const prev = lastVersionRef.current;
        setCatalogVersion(payload.version);
        lastVersionRef.current = payload.version;
        // First tick after connect: catch PF-0002 deferral-window mutations.
        if (!connectResyncDoneRef.current) {
          connectResyncDoneRef.current = true;
          scheduleListRefresh();
          return;
        }
        // Later version bumps without a product.* delivery still need a soft refresh.
        if (prev !== null && payload.version > prev) {
          scheduleListRefresh();
        }
        return;
      }

      if (type === 'product.removed') {
        const id =
          typeof payload.id === 'string'
            ? payload.id
            : typeof payload.productId === 'string'
              ? payload.productId
              : null;
        if (!id) return;
        setRemovedIds((m) => ({ ...m, [id]: true }));
        setPatchesById((m) => ({
          ...m,
          [id]: { ...(m[id] ?? {}), removed: true, inStock: false, availableQuantity: 0 },
        }));
        setInjectedById((m) => {
          if (!m[id]) return m;
          const next = { ...m };
          delete next[id];
          return next;
        });
        knownIdsRef.current.delete(id);
        scheduleListRefresh();
        return;
      }

      if (type === 'product.updated' || type === 'stock.changed') {
        const id =
          typeof payload.id === 'string'
            ? payload.id
            : typeof payload.productId === 'string'
              ? payload.productId
              : null;
        if (!id) return;

        const status = typeof payload.status === 'string' ? payload.status : undefined;
        const slug = typeof payload.slug === 'string' ? payload.slug : undefined;
        if (status && status !== 'LIVE') {
          setRemovedIds((m) => ({ ...m, [id]: true }));
          setPatchesById((m) => ({
            ...m,
            [id]: {
              ...(m[id] ?? {}),
              removed: true,
              inStock: false,
              availableQuantity: 0,
              status,
            },
          }));
          setInjectedById((m) => {
            if (!m[id]) return m;
            const next = { ...m };
            delete next[id];
            return next;
          });
          knownIdsRef.current.delete(id);
          scheduleListRefresh();
          return;
        }

        const stockStatus =
          typeof payload.stockStatus === 'string'
            ? (payload.stockStatus as StockStatus)
            : undefined;
        const patch: LivePatch = {
          priceCents: priceCentsFromPayload(payload),
          stockStatus,
          stockLeft:
            payload.stockLeft === null || typeof payload.stockLeft === 'number'
              ? (payload.stockLeft as number | null)
              : undefined,
          inStock:
            stockStatus === 'out_of_stock' ? false : stockStatus ? true : undefined,
          availableQuantity:
            typeof payload.stockLeft === 'number' ? payload.stockLeft : undefined,
          status,
        };
        setRemovedIds((m) => {
          if (!m[id]) return m;
          const next = { ...m };
          delete next[id];
          return next;
        });
        setPatchesById((m) => ({ ...m, [id]: { ...(m[id] ?? {}), ...patch } }));

        const known = knownIdsRef.current.has(id);
        // Unknown LIVE ids: targeted slug fetch only (payload has no name/image).
        // Avoid router.refresh here — inject is enough for open lists.
        if (!known && slug) {
          void injectBySlug(id, slug);
        } else {
          knownIdsRef.current.add(id);
          // Known rows: price/stock patches already applied; soft refresh for name/image.
          if (type === 'product.updated') scheduleListRefresh();
        }
      }
    },
    [injectBySlug, scheduleListRefresh],
  );

  const pollSync = useCallback(async () => {
    if (typeof document !== 'undefined' && document.hidden) return;
    try {
      const sync = await catalogService.getCatalogSync();
      if (!sync) return;
      if (lastVersionRef.current === null) {
        lastVersionRef.current = sync.version;
        setCatalogVersion(sync.version);
        return;
      }
      if (sync.version !== lastVersionRef.current) {
        lastVersionRef.current = sync.version;
        setCatalogVersion(sync.version);
        scheduleListRefresh();
      }
    } catch {
      // non-blocking
    }
  }, [scheduleListRefresh]);

  const pollBurstRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const startPollingFallback = useCallback(() => {
    if (pollTimerRef.current) return;
    try {
      document.documentElement.dataset.catalogSse = 'polling';
    } catch {
      /* ignore */
    }
    // Baseline version without refresh, then soft-refresh so deferred creates appear.
    void pollSync().then(() => scheduleListRefresh());
    // Burst polls for ~20s after SSE death so catalogue mutations are not stuck
    // waiting for the steady 30s tick (also keeps e2e "/stream blocked" honest).
    if (pollBurstRef.current) clearInterval(pollBurstRef.current);
    let bursts = 0;
    pollBurstRef.current = setInterval(() => {
      bursts += 1;
      void pollSync();
      if (bursts >= 10 && pollBurstRef.current) {
        clearInterval(pollBurstRef.current);
        pollBurstRef.current = null;
      }
    }, 2000);
    pollTimerRef.current = setInterval(pollSync, 30_000);
  }, [pollSync, scheduleListRefresh]);

  const stopPollingFallback = useCallback(() => {
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    if (pollBurstRef.current) {
      clearInterval(pollBurstRef.current);
      pollBurstRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!needsLive) {
      esRef.current?.close();
      esRef.current = null;
      stopPollingFallback();
      return;
    }

    const url = streamUrl();
    let cancelled = false;
    let backoffMs = 1000;

    const openSse = () => {
      if (cancelled || typeof document === 'undefined') return;
      if (document.hidden) return;
      if (typeof EventSource === 'undefined') {
        startPollingFallback();
        return;
      }
      if (!url) {
        startPollingFallback();
        return;
      }

      esRef.current?.close();
      const es = new EventSource(url);
      esRef.current = es;

      es.onopen = () => {
        sseFailRef.current = 0;
        backoffMs = 1000;
        stopPollingFallback();
        // E2E + diagnostics: wait for this before mutating catalogue (flake root cause).
        try {
          document.documentElement.dataset.catalogSse = 'open';
        } catch {
          /* ignore */
        }
      };

      es.onmessage = (ev) => applyEvent(ev);
      es.addEventListener('product.updated', applyEvent as EventListener);
      es.addEventListener('stock.changed', applyEvent as EventListener);
      es.addEventListener('product.removed', applyEvent as EventListener);
      es.addEventListener('catalog.version', applyEvent as EventListener);
      es.addEventListener('resync', applyEvent as EventListener);

      es.onerror = () => {
        es.close();
        esRef.current = null;
        try {
          document.documentElement.dataset.catalogSse = 'error';
        } catch {
          /* ignore */
        }
        sseFailRef.current += 1;
        const capUrl = streamCapacityUrl();
        const afterCapCheck = (capRefused: boolean) => {
          if (capRefused || sseFailRef.current >= 3) {
            sseFailRef.current = Math.max(sseFailRef.current, 3);
            try {
              document.documentElement.dataset.catalogSse = 'polling';
            } catch {
              /* ignore */
            }
            startPollingFallback();
            return;
          }
          const jitter = Math.floor(Math.random() * 400);
          const wait = Math.min(30_000, backoffMs) + jitter;
          backoffMs = Math.min(30_000, backoffMs * 2);
          window.setTimeout(() => {
            if (!cancelled && !document.hidden) openSse();
          }, wait);
        };
        // EventSource hides HTTP status; probe capacity so 429/503 → polling immediately.
        if (!capUrl) {
          afterCapCheck(false);
          return;
        }
        void fetch(capUrl, { credentials: 'omit', cache: 'no-store' })
          .then(async (r) => {
            if (r.status === 429 || r.status === 503) return true;
            try {
              const body = (await r.json()) as {
                data?: { available?: boolean };
                available?: boolean;
              };
              const available = body.data?.available ?? body.available;
              return available === false;
            } catch {
              return false;
            }
          })
          .then((refused) => afterCapCheck(!!refused))
          .catch(() => afterCapCheck(false));
      };
    };

    const onVisibility = () => {
      if (document.hidden) {
        esRef.current?.close();
        esRef.current = null;
        stopPollingFallback();
      } else if (sseFailRef.current >= 3) {
        startPollingFallback();
      } else {
        openSse();
      }
    };

    // Defer SSE past LCP/TBT window — idle or 2.5s fallback, whichever first.
    let idleId: number | null = null;
    let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
    let started = false;
    const startWhenIdle = () => {
      if (cancelled || started) return;
      started = true;
      openSse();
    };
    if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
      idleId = window.requestIdleCallback(() => startWhenIdle(), { timeout: 2500 });
    } else {
      fallbackTimer = setTimeout(startWhenIdle, 2500);
    }
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      cancelled = true;
      if (idleId != null && typeof window !== 'undefined' && 'cancelIdleCallback' in window) {
        window.cancelIdleCallback(idleId);
      }
      if (fallbackTimer) clearTimeout(fallbackTimer);
      document.removeEventListener('visibilitychange', onVisibility);
      esRef.current?.close();
      esRef.current = null;
      stopPollingFallback();
      if (refreshTimerRef.current) {
        clearTimeout(refreshTimerRef.current);
        refreshTimerRef.current = null;
      }
    };
  }, [needsLive, applyEvent, startPollingFallback, stopPollingFallback]);

  const refreshNow = useCallback(async () => {
    await pollSync();
    router.refresh();
  }, [pollSync, router]);

  const getLiveProduct = useCallback(
    (initial: Product): Product => {
      if (!initial) return initial;
      if (initial.id) knownIdsRef.current.add(initial.id);
      if (removedIds[initial.id]) {
        return applyPatch(initial, { removed: true });
      }
      const patch = patchesById[initial.id];
      return patch ? applyPatch(initial, patch) : initial;
    },
    [patchesById, removedIds],
  );

  const getLiveProductsList = useCallback(
    (initialList: Product[]): Product[] => {
      if (!Array.isArray(initialList)) return initialList;
      for (const p of initialList) {
        if (p?.id) knownIdsRef.current.add(p.id);
      }
      const existing = new Set(initialList.map((p) => p.id));
      const injected = Object.values(injectedById).filter(
        (p) => p?.id && !existing.has(p.id) && !removedIds[p.id],
      );
      return [...injected, ...initialList.filter((p) => !removedIds[p.id])].map((p) =>
        getLiveProduct(p),
      );
    },
    [getLiveProduct, injectedById, removedIds],
  );

  const getCartStockIssue = useCallback(
    (productId: string, requestedQty: number): LiveStockIssue | null => {
      const patch = patchesById[productId];
      if (!patch && !removedIds[productId]) return null;
      if (removedIds[productId] || patch?.removed) {
        return {
          productId,
          requested: requestedQty,
          available: 0,
          soldOut: true,
        };
      }
      const available =
        typeof patch?.availableQuantity === 'number'
          ? patch.availableQuantity
          : typeof patch?.stockLeft === 'number'
            ? patch.stockLeft
            : null;
      if (patch?.stockStatus === 'out_of_stock' || patch?.inStock === false) {
        return {
          productId,
          requested: requestedQty,
          available: 0,
          soldOut: true,
        };
      }
      if (available === null) return null;
      if (available < requestedQty) {
        return {
          productId,
          requested: requestedQty,
          available,
          soldOut: available <= 0,
        };
      }
      return null;
    },
    [patchesById, removedIds],
  );

  const value = useMemo(
    () => ({
      liveProductsMap: {},
      liveProductsBySlug: {},
      getLiveProduct,
      getLiveProductsList,
      getCartStockIssue,
      refreshNow,
      catalogVersion,
    }),
    [getLiveProduct, getLiveProductsList, getCartStockIssue, refreshNow, catalogVersion],
  );

  return (
    <RealtimeCatalogContext.Provider value={value}>
      {children}
    </RealtimeCatalogContext.Provider>
  );
}
