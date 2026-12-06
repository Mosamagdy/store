import React from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { catalogService, settingsService } from '@/lib/api';
import { ProductInteractiveBox } from '@/features/product-details/ProductInteractiveBox';
import { ProductGrid } from '@/features/catalog/ProductGrid';
import { ProductBundleUpsell } from '@/features/product-details/ProductBundleUpsell';
import { ProductGone } from '@/components/product/ProductGone';
import { buildProductJsonLd } from '@/lib/seo/product-jsonld';
import { SITE_BRAND, siteUrl } from '@/lib/brand';
import { ChevronLeft } from 'lucide-react';
import { ensureStaticParams, isBuildPlaceholder } from '@/lib/static-params';

interface ProductDetailPageProps {
  params: Promise<{ slug: string }>;
}

export async function generateStaticParams() {
  try {
    const slugs = await catalogService.listProductSlugs();
    if (slugs.length > 0) {
      return ensureStaticParams(slugs.map((s) => ({ slug: s.slug })));
    }
  } catch {
    // fall through
  }
  const products = await catalogService.getProducts();
  return ensureStaticParams(products.map((p) => ({ slug: p.slug })));
}

export async function generateMetadata({ params }: ProductDetailPageProps): Promise<Metadata> {
  const { slug } = await params;
  if (isBuildPlaceholder(slug)) {
    return { title: 'المنتج', robots: { index: false, follow: false } };
  }
  const detail = await catalogService.getProductDetail(slug);
  const base = siteUrl();

  if (detail.kind === 'gone') {
    return {
      title: 'المنتج لم يعد متاحاً',
      robots: { index: false, follow: false },
    };
  }
  if (detail.kind === 'busy') {
    return {
      title: 'الخادم مشغول',
      robots: { index: false, follow: false },
    };
  }

  const product = detail.product;
  if (!product) {
    return { title: 'المنتج غير موجود' };
  }

  const canonical = `${base}/products/${product.slug}`;

  return {
    title: `${product.name} | ${SITE_BRAND.titleSuffixAr}`,
    description: product.shortDescription,
    alternates: { canonical },
    openGraph: {
      title: product.name,
      description: product.shortDescription,
      url: canonical,
      siteName: SITE_BRAND.legalName,
      locale: 'ar_EG',
      type: 'website',
      images: [{ url: product.thumbnail || product.images[0], alt: product.name }],
    },
    twitter: {
      card: 'summary_large_image',
      title: product.name,
      description: product.shortDescription,
      images: [product.thumbnail || product.images[0]],
    },
  };
}

export default async function ProductDetailPage({ params }: ProductDetailPageProps) {
  const { slug } = await params;
  if (isBuildPlaceholder(slug)) notFound();

  const detail = await catalogService.getProductDetail(slug);

  if (detail.kind === 'gone') {
    return <ProductGone slug={slug} />;
  }

  if (detail.kind === 'busy') {
    return (
      <div className="min-h-[50vh] flex flex-col items-center justify-center gap-3 px-4 text-center">
        <p className="text-lg font-black text-[#13382c]">الخادم مشغول مؤقتاً</p>
        <p className="text-sm text-[#596b60] max-w-md">
          لم نتمكن من تحميل المنتج الآن بسبب الضغط. حدّث الصفحة بعد لحظات — البيانات السابقة تبقى متاحة
          في التصفح العادي.
        </p>
        <Link
          href={`/products/${encodeURIComponent(slug)}`}
          className="mt-2 rounded-xl bg-[#13382c] text-white text-sm font-bold px-4 py-2"
        >
          إعادة المحاولة
        </Link>
      </div>
    );
  }

  const product = detail.product;
  if (!product) {
    notFound();
  }

  const [relatedProducts, settings] = await Promise.all([
    catalogService.getRelatedProducts(product.slug, product.category, 3),
    settingsService.getPublicSettings().catch(() => null),
  ]);

  const { productScript, breadcrumbScript } = buildProductJsonLd(
    product,
    settings?.storeName || SITE_BRAND.legalName
  );

  return (
    <div className="py-8 bg-[#fbf9f5]">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: productScript }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: breadcrumbScript }} />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
        <div className="flex items-center gap-2 text-xs text-[#596b60] flex-wrap">
          <Link href="/" className="hover:text-[#13382c]">
            الرئيسية
          </Link>
          <ChevronLeft className="w-3.5 h-3.5" />
          <Link href="/products" className="hover:text-[#13382c]">
            المنتجات
          </Link>
          <ChevronLeft className="w-3.5 h-3.5" />
          <Link href={`/categories/${product.category}`} className="hover:text-[#13382c]">
            {product.categoryName}
          </Link>
          <ChevronLeft className="w-3.5 h-3.5" />
          <span className="text-[#13382c] font-bold truncate max-w-xs">{product.name}</span>
        </div>

        <ProductInteractiveBox product={product} />

        <ProductBundleUpsell />

        {relatedProducts.length > 0 && (
          <div className="space-y-6 pt-6">
            <RelatedHeader count={relatedProducts.length} />
            <ProductGrid products={relatedProducts} columns={3} />
          </div>
        )}
      </div>
    </div>
  );
}

function RelatedHeader({ count }: { count: number }) {
  return (
    <div className="flex items-center justify-between">
      <div>
        <h3 className="text-xl sm:text-2xl font-black text-[#13382c]">منتجات مكملة قد تعجبكِ أيضاً</h3>
        <p className="text-xs text-[#596b60]">عروض مختارة ({count})</p>
      </div>
      <Link
        href="/products"
        className="text-xs font-bold text-[#13382c] hover:text-[#c49d68] transition hidden sm:inline"
      >
        تصفح الكتالوج كاملاً
      </Link>
    </div>
  );
}