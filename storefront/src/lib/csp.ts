/**
 * Production Content-Security-Policy for the Elixir storefront (QA-0034).
 *
 * Notes:
 * - `unsafe-inline` is retained for Next.js inline bootstrapping/styles.
 * - `unsafe-eval` is omitted in production.
 * - Paymob Unified Checkout uses full-page redirect to accept.paymob.com;
 *   frame-src / form-action / connect-src allow that host for redirect + return.
 */

export type CspBuildOptions = {
  isProduction: boolean;
  /** Absolute API origin, e.g. https://api.example.com (no path). */
  apiOrigin?: string;
  /** Optional CDN origin host (hostname only or full URL). */
  cdnHost?: string;
  /** Upload/API host used for img-src (hostname). */
  uploadHost?: string;
  /** Extra Paymob hosts beyond the default accept.paymob.com. */
  paymobHosts?: string[];
  /** Optional Sentry ingest origin (https://oN.ingest.sentry.io) for connect-src. */
  sentryOrigin?: string;
};

const DEFAULT_PAYMOB_HOSTS = ['accept.paymob.com'];

function originFromUrl(raw: string | undefined): string | undefined {
  if (!raw?.trim()) return undefined;
  try {
    return new URL(raw).origin;
  } catch {
    return undefined;
  }
}

function hostFromMaybeUrl(raw: string | undefined): string | undefined {
  if (!raw?.trim()) return undefined;
  try {
    if (raw.includes('://')) return new URL(raw).hostname;
    return raw.replace(/\/+$/, '');
  } catch {
    return undefined;
  }
}

export function buildContentSecurityPolicy(opts: CspBuildOptions): string {
  const uploadHost = opts.uploadHost || 'localhost';
  const cdnHost = hostFromMaybeUrl(opts.cdnHost);
  const paymobHosts = [...DEFAULT_PAYMOB_HOSTS, ...(opts.paymobHosts ?? [])].filter(
    Boolean,
  );
  const paymobOrigins = [...new Set(paymobHosts)].map((h) => `https://${h}`);

  const apiOrigin =
    opts.apiOrigin ||
    originFromUrl(process.env.NEXT_PUBLIC_API_URL) ||
    undefined;

  const scriptSrc = opts.isProduction
    ? "script-src 'self' 'unsafe-inline'"
    : "script-src 'self' 'unsafe-inline' 'unsafe-eval'";

  const connectParts = ["'self'", ...paymobOrigins];
  if (apiOrigin) connectParts.push(apiOrigin);
  // Only when a DSN is configured. Unset Sentry must not widen connect-src.
  if (opts.sentryOrigin) connectParts.push(opts.sentryOrigin);
  if (!opts.isProduction) {
    connectParts.push(
      'http://localhost:*',
      'http://127.0.0.1:*',
      'ws://localhost:*',
      'ws://127.0.0.1:*',
    );
  }

  const imgParts = [
    "'self'",
    'data:',
    'blob:',
    `https://${uploadHost}`,
    'https://images.unsplash.com',
    'https://plus.unsplash.com',
  ];
  if (cdnHost) imgParts.push(`https://${cdnHost}`);

  const frameSrc = ["'self'", ...paymobOrigins].join(' ');
  const formAction = ["'self'", ...paymobOrigins].join(' ');

  return [
    "default-src 'self'",
    scriptSrc,
    "style-src 'self' 'unsafe-inline'",
    `img-src ${imgParts.join(' ')}`,
    "font-src 'self' data:",
    `connect-src ${connectParts.join(' ')}`,
    `frame-src ${frameSrc}`,
    `form-action ${formAction}`,
    "frame-ancestors 'none'",
    "base-uri 'self'",
  ].join('; ');
}
