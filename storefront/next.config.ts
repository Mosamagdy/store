import type { NextConfig } from 'next';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getBackendBaseUrl } from './src/lib/api-config';
import { buildContentSecurityPolicy } from './src/lib/csp';
import { sentryIngestOrigin } from './src/lib/sentry-options.mjs';

const configDir = dirname(fileURLToPath(import.meta.url));

if (process.env.NODE_ENV === 'production' && !process.env.NEXT_PUBLIC_API_URL?.trim()) {
  throw new Error('NEXT_PUBLIC_API_URL is required in production');
}
if (process.env.NODE_ENV === 'production' && !process.env.NEXT_PUBLIC_SITE_URL?.trim()) {
  throw new Error('NEXT_PUBLIC_SITE_URL is required in production');
}
const allowLoopback =
  process.env.STOREFRONT_ALLOW_LOOPBACK_API === '1' ||
  process.env.ALLOW_LOOPBACK_API === '1';
if (
  process.env.NODE_ENV === 'production' &&
  !allowLoopback &&
  /localhost|127\.0\.0\.1|\[::1\]/i.test(process.env.NEXT_PUBLIC_API_URL ?? '')
) {
  throw new Error('NEXT_PUBLIC_API_URL must not point at localhost in production');
}
if (
  process.env.NODE_ENV === 'production' &&
  !allowLoopback &&
  /localhost|127\.0\.0\.1|\[::1\]/i.test(process.env.NEXT_PUBLIC_SITE_URL ?? '')
) {
  throw new Error('NEXT_PUBLIC_SITE_URL must not point at localhost in production');
}

const uploadHost = (() => {
  try {
    return new URL(getBackendBaseUrl()).hostname;
  } catch {
    return 'localhost';
  }
})();

const cdnHost = process.env.NEXT_PUBLIC_CDN_URL
  ? (() => {
      try {
        return new URL(process.env.NEXT_PUBLIC_CDN_URL).hostname;
      } catch {
        return undefined;
      }
    })()
  : undefined;

const apiOrigin = (() => {
  try {
    return new URL(getBackendBaseUrl()).origin;
  } catch {
    return undefined;
  }
})();

const nextConfig: NextConfig = {
  outputFileTracingRoot: configDir,
  compress: true,
  poweredByHeader: false,

  async headers() {
    const csp = buildContentSecurityPolicy({
      isProduction: process.env.NODE_ENV === 'production',
      apiOrigin,
      cdnHost,
      uploadHost,
      sentryOrigin: sentryIngestOrigin(
        process.env.NEXT_PUBLIC_SENTRY_DSN || process.env.SENTRY_DSN,
      ),
    });

    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-XSS-Protection', value: '1; mode=block' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=()',
          },
          {
            key: 'Strict-Transport-Security',
            value: 'max-age=63072000; includeSubDomains; preload',
          },
          { key: 'Content-Security-Policy', value: csp },
        ],
      },
      {
        source: '/(.*\\.webp|.*\\.avif|.*\\.png|.*\\.jpg|.*\\.jpeg|.*\\.svg|.*\\.ico|.*\\.woff2)',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=31536000, immutable',
          },
        ],
      },
    ];
  },

  async rewrites() {
    const backendOrigin = getBackendBaseUrl();
    return [
      {
        source: '/uploads/:path*',
        destination: `${backendOrigin}/uploads/:path*`,
      },
    ];
  },

  images: {
    formats: ['image/avif', 'image/webp'],
    minimumCacheTTL: 31536000,
    deviceSizes: [360, 480, 640, 750, 828, 1080, 1200, 1920],
    imageSizes: [16, 32, 48, 64, 96, 128, 256, 384],
    remotePatterns: [
      { protocol: 'https', hostname: uploadHost, pathname: '/uploads/**' },
      ...(cdnHost ? [{ protocol: 'https' as const, hostname: cdnHost, pathname: '/**' }] : []),
      { protocol: 'https', hostname: 'images.unsplash.com' },
      { protocol: 'https', hostname: 'plus.unsplash.com' },
      ...(process.env.NODE_ENV !== 'production'
        ? [
            { protocol: 'http' as const, hostname: 'localhost', port: '3000', pathname: '/uploads/**' },
            { protocol: 'http' as const, hostname: 'localhost', port: '3001', pathname: '/uploads/**' },
            { protocol: 'http' as const, hostname: '127.0.0.1', port: '3000', pathname: '/uploads/**' },
            { protocol: 'http' as const, hostname: '127.0.0.1', port: '3001', pathname: '/uploads/**' },
          ]
        : []),
    ],
  },
  experimental: {
    optimizePackageImports: ['lucide-react', 'zod'],
  },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      '*.css': {
        loaders: ['@tailwindcss/turbopack'],
        as: '*.css',
      },
    },
  },
};

export default nextConfig;