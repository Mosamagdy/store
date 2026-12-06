/**
 * Unified API / site URL resolution. Production builds fail when required env is missing.
 */

function isProductionBuild(): boolean {
  return process.env.NODE_ENV === 'production';
}

export function mocksAllowed(): boolean {
  return (
    process.env.NODE_ENV !== 'production' &&
    process.env.NEXT_PUBLIC_USE_MOCKS === 'true'
  );
}

function resolveRawApiUrl(): string {
  const raw = process.env.NEXT_PUBLIC_API_URL?.trim();
  if (raw) {
    // Loopback refusal is enforced at build time in next.config.ts (server-only
    // STOREFRONT_ALLOW_LOOPBACK_API). Do not re-throw in the browser bundle —
    // non-NEXT_PUBLIC_ flags are undefined client-side and would break harness builds.
    return raw.replace(/\/+$/, '');
  }
  if (isProductionBuild()) {
    throw new Error('NEXT_PUBLIC_API_URL is required in production');
  }
  return 'http://localhost:3000/api/v1';
}

const RAW_API_URL = resolveRawApiUrl();

/** Direct backend URL (server components, BFF handlers). */
export function getApiUrl(path: string): string {
  const base = RAW_API_URL.replace(/\/+$/, '');
  const cleanPath = path.startsWith('/') ? path : `/${path}`;

  if (base.endsWith('/api/v1')) {
    return `${base}${cleanPath}`;
  }
  if (cleanPath.startsWith('/api/v1/')) {
    return `${base}${cleanPath}`;
  }
  return `${base}/api/v1${cleanPath}`;
}

/** Browser-facing BFF path (httpOnly auth cookies). */
export function getBffApiUrl(path: string): string {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const apiPath = cleanPath.startsWith('/api/v1/') ? cleanPath.slice('/api/v1'.length) : cleanPath;
  return `/api/v1${apiPath}`;
}

export function getBackendBaseUrl(): string {
  const raw = RAW_API_URL.replace(/\/+$/, '');
  return raw.replace(/\/api\/v1\/?$/, '');
}

export function getRawApiUrl(): string {
  return RAW_API_URL;
}