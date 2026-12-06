import React from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import Image from 'next/image';
import { marketingService } from '@/lib/api';
import { ensureStaticParams, isBuildPlaceholder } from '@/lib/static-params';
import { ChevronLeft, Clock, Calendar, Sparkles } from 'lucide-react';

interface ArticlePageProps {
  params: Promise<{ slug: string }>;
}

export const instant = false;

export async function generateStaticParams() {
  const articles = await marketingService.getBlogArticles();
  return ensureStaticParams(articles.map((a) => ({ slug: a.slug })));
}

export async function generateMetadata({ params }: ArticlePageProps): Promise<Metadata> {
  const { slug } = await params;
  if (isBuildPlaceholder(slug)) {
    return { title: 'المقال', robots: { index: false, follow: false } };
  }
  const article = await marketingService.getArticleBySlug(slug);

  if (!article) {
    return { title: 'المقال غير موجود' };
  }

  return {
    title: `${article.title} | إكسير`,
    description: article.excerpt,
    openGraph: {
      title: article.title,
      description: article.excerpt,
      type: 'article',
      publishedTime: article.publishedAt,
      images: [{ url: article.coverImage }],
    },
  };
}

export default async function ArticlePage({ params }: ArticlePageProps) {
  const { slug } = await params;
  if (isBuildPlaceholder(slug)) notFound();

  const article = await marketingService.getArticleBySlug(slug);

  if (!article) {
    notFound();
  }

  // Google JSON-LD Article Schema for SEO
  const articleSchema = {
    '@context': 'https://schema.org',
    '@type': 'MedicalWebPage',
    headline: article.title,
    description: article.excerpt,
    image: [article.coverImage],
    datePublished: article.publishedAt,
    author: {
      '@type': 'Person',
      name: article.author.name,
      jobTitle: article.author.role,
    },
    publisher: {
      '@type': 'Organization',
      name: 'إكسير',
    },
  };

  return (
    <article className="py-10 bg-[#fbf9f5]">
      {/* Inject Structured Data */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(articleSchema) }}
      />

      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        
        {/* Breadcrumb Navigation */}
        <div className="flex items-center gap-2 text-xs text-[#596b60]">
          <Link href="/" className="hover:text-[#13382c]">الرئيسية</Link>
          <ChevronLeft className="w-3.5 h-3.5" />
          <Link href="/blog" className="hover:text-[#13382c]">المدونة</Link>
          <ChevronLeft className="w-3.5 h-3.5" />
          <span className="text-[#13382c] font-bold truncate max-w-xs">{article.title}</span>
        </div>

        {/* Article Header */}
        <div className="space-y-4">
          <span className="px-3 py-1 rounded-full bg-[#13382c] text-white text-xs font-bold">
            {article.category}
          </span>
          <h1 className="text-2xl sm:text-4xl font-black text-[#13382c] leading-tight">
            {article.title}
          </h1>

          <div className="flex flex-wrap items-center justify-between gap-4 py-4 border-y border-[#e5ded3] text-xs text-[#596b60]">
            <div className="flex items-center gap-3">
              <div className="relative w-10 h-10 rounded-full overflow-hidden bg-neutral-200">
                <Image
                  src={article.author.avatar}
                  alt={article.author.name}
                  fill
                  sizes="40px"
                  className="object-cover"
                />
              </div>
              <div>
                <div className="font-bold text-[#1a241f] text-sm">
                  {article.author.name}
                </div>
                <div className="text-[11px] text-[#596b60]">
                  {article.author.role}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-4">
              <span className="flex items-center gap-1">
                <Clock className="w-4 h-4 text-[#c49d68]" />
                {article.readingTimeMinutes} دقائق قراءة
              </span>
              <span className="flex items-center gap-1">
                <Calendar className="w-4 h-4 text-[#c49d68]" />
                {article.publishedAt}
              </span>
            </div>
          </div>
        </div>

        {/* Cover Image */}
        <div className="relative w-full aspect-16/9 rounded-3xl overflow-hidden bg-[#f4efe6] shadow-md">
          <Image
            src={article.coverImage}
            alt={article.title}
            fill
            sizes="(max-width: 896px) 100vw, 896px"
            priority
            className="object-cover"
          />
        </div>

        {/* Article Body */}
        <div className="bg-white rounded-3xl p-6 sm:p-10 border border-[#e5ded3] shadow-xs space-y-6 text-sm sm:text-base text-[#1a241f] leading-loose">
          <p className="font-semibold text-[#13382c] text-base sm:text-lg border-r-4 border-[#c49d68] pr-4">
            {article.excerpt}
          </p>
          <div className="space-y-4 font-normal text-[#2a3830]">
            <p>{article.content}</p>
            <p>
              تعتمد فلسفتنا العلاجية على تحقيق التوازن الدقيق بين حرق الدهون الزائدة من جهة، ودعم مرونة الأنسجة والجلد من جهة أخرى، لضمان عدم ظهور أي ترهلات أثناء النزول بالوزن، مع الالتزام التام بنمط حياة صحي متوازن.
            </p>
          </div>

          {/* Tags */}
          <div className="pt-6 border-t border-[#f4efe6] flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold text-[#13382c]">الكلمات المفتاحية:</span>
            {article.tags.map((tag) => (
              <span
                key={tag}
                className="px-3 py-1 rounded-full bg-[#fbf9f5] border border-[#e5ded3] text-xs text-[#596b60]"
              >
                #{tag}
              </span>
            ))}
          </div>
        </div>

        {/* Related Product Callout */}
        <div className="p-6 rounded-3xl bg-gradient-to-r from-[#13382c] to-[#0a2119] text-white flex flex-col sm:flex-row items-center justify-between gap-6 shadow-xl">
          <div className="space-y-1 text-center sm:text-right">
            <div className="flex items-center gap-1.5 text-xs text-[#c49d68] font-bold">
              <Sparkles className="w-4 h-4" />
              <span>هل ترغبين في استشارة مخصصة؟</span>
            </div>
            <h3 className="text-lg font-black">
              تواصلي الآن مع أخصائي التغذية العلاجية مجاناً
            </h3>
          </div>

          <Link
            href="/products"
            className="px-6 py-3 rounded-full bg-[#c49d68] hover:bg-[#b08852] text-[#0a2119] font-black text-xs sm:text-sm shrink-0 transition"
          >
            تصفح المنتجات الطبية
          </Link>
        </div>

      </div>
    </article>
  );
}
