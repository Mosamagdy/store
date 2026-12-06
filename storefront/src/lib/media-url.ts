import { LOCAL_IMAGES } from '@/lib/local-assets';
import { getBackendBaseUrl } from '@/lib/api-config';

/**
 * Resolve product/media URLs for the storefront.
 *
 * Uploaded files are stored on the backend and rewritten through the storefront
 * at `/uploads/*` (see next.config.ts). We keep those as same-origin paths so
 * `next/image` can optimize them via the internal fetcher. Absolute
 * `http://127.0.0.1:3001/uploads/...` URLs are rejected by Next's image
 * optimizer (private-IP SSRF guard → HTTP 400 "url parameter is not allowed").
 */
export function resolveMediaUrl(url?: string | null): string {
  if (!url) return LOCAL_IMAGES.serum;
  if (url.startsWith('data:')) return url;

  if (url.startsWith('http://') || url.startsWith('https://')) {
    try {
      const parsed = new URL(url);
      if (parsed.pathname.startsWith('/uploads/')) {
        return `${parsed.pathname}${parsed.search}`;
      }
      // Same backend origin but unexpected path — still prefer pathname if it
      // matches our API host so we do not leak loopback into next/image.
      const backend = new URL(getBackendBaseUrl());
      if (parsed.origin === backend.origin && parsed.pathname.startsWith('/uploads/')) {
        return `${parsed.pathname}${parsed.search}`;
      }
    } catch {
      // fall through
    }
    return url;
  }

  if (url.startsWith('/uploads/') || url.startsWith('uploads/')) {
    return url.startsWith('/') ? url : `/${url}`;
  }

  return url.startsWith('/') ? url : `/${url}`;
}
