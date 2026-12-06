import { NextResponse, type NextRequest } from 'next/server';
import { getApiUrl } from '@/lib/api-config';
import { getCachedProductDoc, setCachedProductDoc } from '@/lib/product-gone-cache';

/**
 * R4-0001 / QA-0003: product document HTTP status must be authoritative.
 * Soft-deleted → rewrite to Route Handler that returns **410**.
 * Never-existed → rewrite to Route Handler that returns **404**.
 *
 * Do NOT rely on `NextResponse.rewrite(url, { status })` alone: with
 * `cacheComponents: true`, a prerendered page's stored 200 overwrites the
 * rewrite status (Next.js #101590). Destination Route Handlers set status.
 */
export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const match = /^\/products\/([^/]+)\/?$/.exec(pathname);
  if (!match) return NextResponse.next();

  const slug = decodeURIComponent(match[1]!);
  if (slug.startsWith('_') || slug === 'gone' || slug === 'missing') {
    return NextResponse.next();
  }

  // Only sticky-cache soft-deletes (410). `ok` / `missing` must re-hit the API so
  // ARCHIVE→404 then DELETE→410 and LIVE→gone transitions are not stuck for TTL.
  let state = getCachedProductDoc(slug);
  if (state !== 'gone') {
    state = await lookupProductDoc(slug);
    if (state === 'gone') setCachedProductDoc(slug, state);
  }

  if (state === 'ok') return NextResponse.next();

  const rewriteUrl = request.nextUrl.clone();
  rewriteUrl.pathname =
    state === 'gone'
      ? `/products/gone/${encodeURIComponent(slug)}`
      : `/products/missing/${encodeURIComponent(slug)}`;

  const response = NextResponse.rewrite(rewriteUrl);
  response.headers.set('x-robots-tag', 'noindex, nofollow');
  response.headers.set('x-middleware-cache', 'no-cache');
  response.headers.set('cache-control', 'private, no-store');
  return response;
}

async function lookupProductDoc(slug: string): Promise<'ok' | 'gone' | 'missing'> {
  try {
    const url = getApiUrl(`/products/${encodeURIComponent(slug)}`);
    const res = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });
    if (res.status === 410) return 'gone';
    if (res.status === 404) return 'missing';
    if (res.ok) return 'ok';
    // Throttle / 5xx: do not sticky-cache; treat as missing so we never paint a
    // soft-deleted product as 200 from a failed open.
    return 'missing';
  } catch {
    return 'missing';
  }
}

export const config = {
  matcher: ['/products/:slug'],
};
