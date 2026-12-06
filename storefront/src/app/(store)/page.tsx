import React from 'react';
import dynamic from 'next/dynamic';
import { catalogService } from '@/lib/api';
import { SITE_BRAND, siteUrl } from '@/lib/brand';
import { safeJsonLd } from '@/lib/safe-json-ld';
import { absoluteUrl } from '@/lib/seo/absolute-url';
import { HeroSection } from '@/features/marketing/HeroSection';
import { ValuePropsBar } from '@/features/marketing/ValuePropsBar';
import { WhyElixirSection } from '@/features/marketing/WhyElixirSection';
import { CoreCollectionSection } from '@/features/marketing/CoreCollectionSection';
import { BenefitsGridSection } from '@/features/marketing/BenefitsGridSection';
import { FormulaJourneySection } from '@/features/marketing/FormulaJourneySection';
import { DoctorStorySection } from '@/features/marketing/DoctorStorySection';
import { EasyOrderStepsSection } from '@/features/marketing/EasyOrderStepsSection';
import { CTABanner } from '@/features/marketing/CTABanner';
import { FAQ_ITEMS_DATA } from '@/features/marketing/faq-data';
// Client-only islands — keep RSC sections as static imports (dynamic() on them inflated client JS).
const ElixirReviewsSection = dynamic(
  () => import('@/features/marketing/ElixirReviewsSection').then((m) => m.ElixirReviewsSection)
);
const FAQAccordionSection = dynamic(
  () => import('@/features/marketing/FAQAccordionSection').then((m) => m.FAQAccordionSection)
);

export const instant = false;

export default async function HomePage() {
  // One products list — derive featured locally (avoids 1–2 extra catalogue round-trips).
  const [products, categories] = await Promise.all([
    catalogService.getProducts({ sortBy: 'newest', limit: 24 }),
    catalogService.getCategories(),
  ]);
  const featuredProduct = products.find((p) => p.isFeatured) ?? products[0] ?? null;

  const origin = siteUrl();

  // 1. Google JSON-LD Organization & Business Schema
  const businessSchema = {
    '@context': 'https://schema.org',
    '@type': 'MedicalBusiness',
    name: `${SITE_BRAND.nameAr} - صيدلانيات الطبيعة (${SITE_BRAND.legalName})`,
    url: origin,
    image: `${origin}/luxury_minimalist_amber_and_frosted_glass_pump_bottle_cosmetic_skincare_facial.webp`,
    logo: `${origin}/png.webp`,
    description: 'تركيبات صيدلانية صُنعت بعناية فائقة لتناغم صحتك وجمالك اليومي بدون مواد كيميائية ضارة.',
    currenciesAccepted: 'EGP',
    paymentAccepted: 'Cash, Credit Card',
    areaServed: 'EG',
    address: {
      '@type': 'PostalAddress',
      addressCountry: 'EG',
      addressLocality: 'Cairo',
    },
    telephone: '+201000000000',
    priceRange: '$$',
  };

  // 2. Google WebSite Schema with Sitelinks Searchbox
  const websiteSchema = {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: 'إكسير - صيدلانيات الطبيعة',
    url: origin,
    potentialAction: {
      '@type': 'SearchAction',
      target: {
        '@type': 'EntryPoint',
        urlTemplate: `${origin}/products?search={search_term_string}`,
      },
      'query-input': 'required name=search_term_string',
    },
  };

  // 3. ItemList Product Schema for Rich Desktop & Mobile Carousel Snippets
  const productsListSchema = {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    itemListElement: products.slice(0, 3).map((p, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      item: {
        '@type': 'Product',
        name: p.name,
        image: absoluteUrl(origin, p.thumbnail || p.images[0]),
        description: p.shortDescription,
        sku: p.id,
        offers: {
          '@type': 'Offer',
          url: `${origin}/products/${p.slug}`,
          priceCurrency: 'EGP',
          price: p.price,
          availability: p.inStock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
        },
        ...(p.reviewCount > 0
          ? {
              aggregateRating: {
                '@type': 'AggregateRating',
                ratingValue: p.rating,
                reviewCount: p.reviewCount,
              },
            }
          : {}),
      },
    })),
  };

  // 4. FAQPage Schema for Rich FAQ Snippets in Google
  const faqSchema = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: FAQ_ITEMS_DATA.map((item) => ({
      '@type': 'Question',
      name: item.q,
      acceptedAnswer: { '@type': 'Answer', text: item.a },
    })),
  };

  return (
    <>
      {/* Inject Structured Data for 100% SEO */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(businessSchema) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(websiteSchema) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(productsListSchema) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(faqSchema) }}
      />

      {/* 1. Hero Section */}
      {featuredProduct && <HeroSection featuredProduct={featuredProduct} />}

      {/* 2. Value Propositions Bar (4 Items) */}
      <ValuePropsBar />

      {/* 3. Why Elixir Section (Philosophy & Extraction) */}
      <WhyElixirSection />

      {/* 4. Core Curated Collection (3 Products + Filter Tabs + Special Offer) */}
      <CoreCollectionSection products={products} categories={categories} />

      {/* 5. Why Choose Elixir? (6 Benefits 3x2 Grid) */}
      <BenefitsGridSection />

      {/* 6. Formula Journey (5 Steps 01 to 05) */}
      <div className="cv-auto">
        <FormulaJourneySection />
      </div>

      {/* 7. Between Science and Innovation (Doctor / Pharmacist Card) */}
      <div className="cv-auto">
        <DoctorStorySection />
      </div>

      {/* 8. Easy Order Journey (4 Steps 01 to 04) */}
      <div className="cv-auto">
        <EasyOrderStepsSection />
      </div>

      {/* 9. Customer Social Proof & Reviews (Stats + 3 Cards) */}
      <div className="cv-auto">
        <ElixirReviewsSection />
      </div>

      {/* 10. FAQ Accordion Section with FAQ Schema */}
      <div className="cv-auto">
        <FAQAccordionSection />
      </div>

      {/* 11. Deep Green CTA Callout Banner */}
      <div className="cv-auto">
        <CTABanner />
      </div>
    </>
  );
}
