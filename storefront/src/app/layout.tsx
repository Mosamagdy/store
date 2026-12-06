import type { Metadata, Viewport } from 'next';
import { Cairo } from 'next/font/google';
import './globals.css';
import { CartProvider } from '@/providers/CartProvider';
import { AuthProvider } from '@/providers/AuthProvider';
import { DeferredRealtimeProvider } from '@/providers/DeferredRealtimeProvider';
import { WebVitalsReporter } from '@/components/metrics/WebVitalsReporter';
import { SentryBootstrap } from '@/components/metrics/SentryBootstrap';
import { SITE_BRAND, siteUrl } from '@/lib/brand';
import { getBackendBaseUrl } from '@/lib/api-config';

const cairo = Cairo({
  subsets: ['arabic', 'latin'],
  display: 'swap',
  variable: '--font-cairo',
  preload: true,
  adjustFontFallback: true,
});

const base = siteUrl();
const ogImage = `${base}/luxury_minimalist_amber_and_frosted_glass_pump_bottle_cosmetic_skincare_facial.webp`;

export const viewport: Viewport = {
  themeColor: '#0f281e',
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
};

export const metadata: Metadata = {
  metadataBase: new URL(base),
  title: {
    default: `${SITE_BRAND.nameAr} | صيدلانيات الطبيعة - مستحضرات صيدلانية نقية`,
    template: `%s | ${SITE_BRAND.titleSuffixAr}`,
  },
  description:
    'معمل إكسير المتخصص في تركيبات العناية الطبيعية والتخسيس الموضعي المصنوعة بأعلى معايير الاستخلاص الصيدلاني البارد. شحن سريع ومعاينة قبل الدفع.',
  keywords: [
    SITE_BRAND.nameAr,
    'صيدلانيات الطبيعة',
    'سيروم النضارة',
    'تخسيس موضعي',
    'كولاجين بحري',
    'عناية بالبشرة',
    'مستحضرات طبيعية',
  ],
  authors: [{ name: SITE_BRAND.legalName }],
  creator: SITE_BRAND.legalName,
  publisher: SITE_BRAND.legalName,
  alternates: {
    canonical: base,
  },
  openGraph: {
    title: `${SITE_BRAND.nameAr} | صيدلانيات الطبيعة`,
    description:
      'معمل إكسير المتخصص في تركيبات العناية الطبيعية والتخسيس الموضعي.',
    url: base,
    siteName: `${SITE_BRAND.nameAr} - ${SITE_BRAND.nameEn}`,
    locale: 'ar_EG',
    type: 'website',
    images: [
      {
        url: ogImage,
        width: 1024,
        height: 1024,
        alt: `${SITE_BRAND.nameAr} - صيدلانيات الطبيعة`,
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: `${SITE_BRAND.nameAr} | صيدلانيات الطبيعة`,
    description: 'معمل إكسير المتخصص في تركيبات العناية الطبيعية والتخسيس الموضعي.',
    images: [ogImage],
  },
  icons: {
    icon: '/png.webp',
    apple: '/png.webp',
  },
  manifest: '/manifest.webmanifest',
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-video-preview': -1,
      'max-image-preview': 'large',
      'max-snippet': -1,
    },
  },
};

const apiOrigin = getBackendBaseUrl();

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="ar" dir="rtl" className={cairo.variable} suppressHydrationWarning>
      <head>
        {/* Zod v4 JIT uses `new Function` unless jitless — required under prod CSP (QA-0034). */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              'globalThis.__zod_globalConfig=Object.assign(globalThis.__zod_globalConfig||{},{jitless:true});',
          }}
        />
        <link rel="preconnect" href={apiOrigin} crossOrigin="anonymous" />
        <link rel="dns-prefetch" href={apiOrigin} />
        {/* Do not preload a static fallback image — it races the real LCP (featured product via next/image). */}
        <script
          type="speculationrules"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              prefetch: [
                {
                  source: 'document',
                  where: {
                    and: [{ href_matches: '/*' }, { not: { href_matches: '/api/*' } }],
                  },
                  eagerness: 'conservative',
                },
              ],
            }),
          }}
        />
      </head>
      {/* Extensions (e.g. ColorZilla) inject attrs like cz-shortcut-listen onto <body> before hydrate. */}
      <body
        className="min-h-screen flex flex-col bg-[#FAF8F5] text-[#1a241f] antialiased selection:bg-[#c49d68]/30 selection:text-[#0f281e] font-sans"
        suppressHydrationWarning
      >
        <WebVitalsReporter />
        <SentryBootstrap />
        <AuthProvider>
          <CartProvider>
            <DeferredRealtimeProvider>{children}</DeferredRealtimeProvider>
          </CartProvider>
        </AuthProvider>
      </body>
    </html>
  );
}