import React from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { BlogArticle } from '@/types';
import { BookOpen, ArrowLeft, Clock, Calendar } from 'lucide-react';

interface BlogPreviewSectionProps {
  articles: BlogArticle[];
}

export function BlogPreviewSection({ articles }: BlogPreviewSectionProps) {
  return (
    <section className="py-16 sm:py-24 bg-white border-t border-[#e5ded3]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        
        {/* Section Header */}
        <div className="flex flex-col md:flex-row md:items-end justify-between mb-12 gap-4">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[#c49d68]">
              <BookOpen className="w-4 h-4" />
              <span>المدونة الطبية والنصائح</span>
            </div>
            <h2 className="text-2xl sm:text-3xl font-black text-[#13382c]">
              أحدث المقالات والإرشادات العلمية
            </h2>
            <p className="text-xs sm:text-sm text-[#596b60]">
              نصائح موثوقة من نخبة من الأطباء لمساعدتكِ على خسارة الوزن بأمان والحفاظ على نضارة بشرتكِ
            </p>
          </div>

          <Link
            href="/blog"
            className="inline-flex items-center gap-2 text-xs font-bold text-[#13382c] hover:text-[#c49d68] transition"
          >
            <span>عرض كافة المقالات</span>
            <ArrowLeft className="w-4 h-4" />
          </Link>
        </div>

        {/* 
          Responsive Grid:
          - Mobile: col-12 (grid-cols-1)
          - Tablet: col-6 (md:grid-cols-2)
          - Laptop/Desktop: lg:grid-cols-2
        */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          {articles.map((article) => (
            <Link
              key={article.id}
              href={`/blog/${article.slug}`}
              className="group flex flex-col sm:flex-row gap-5 p-4 rounded-2xl border border-[#e5ded3] bg-[#fbf9f5] hover:border-[#c49d68] hover:shadow-lg transition-all overflow-hidden"
            >
              <div className="relative w-full sm:w-48 aspect-16/10 sm:aspect-square rounded-xl overflow-hidden shrink-0 bg-[#f4efe6]">
                <Image
                  src={article.coverImage}
                  alt={article.title}
                  fill
                  sizes="(max-width: 640px) 100vw, 200px"
                  className="object-cover group-hover:scale-105 transition-transform duration-500"
                />
                <span className="absolute top-2 right-2 px-2 py-0.5 rounded-md bg-[#13382c] text-white text-[10px] font-bold">
                  {article.category}
                </span>
              </div>

              <div className="flex-1 flex flex-col justify-between space-y-3">
                <div className="space-y-2">
                  <div className="flex items-center gap-3 text-[11px] text-[#596b60]">
                    <span className="flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5" />
                      {article.readingTimeMinutes} دقائق قراءة
                    </span>
                    <span>•</span>
                    <span className="flex items-center gap-1">
                      <Calendar className="w-3.5 h-3.5" />
                      {article.publishedAt}
                    </span>
                  </div>

                  <h3 className="text-sm sm:text-base font-bold text-[#13382c] group-hover:text-[#c49d68] transition line-clamp-2">
                    {article.title}
                  </h3>

                  <p className="text-xs text-[#596b60] line-clamp-2 leading-relaxed">
                    {article.excerpt}
                  </p>
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-[#e5ded3]/60 text-xs">
                  <div className="flex items-center gap-2">
                    <div className="relative w-6 h-6 rounded-full overflow-hidden bg-neutral-200">
                      <Image
                        src={article.author.avatar}
                        alt={article.author.name}
                        fill
                        sizes="24px"
                        className="object-cover"
                      />
                    </div>
                    <span className="font-semibold text-[#1a241f] text-[11px]">
                      {article.author.name}
                    </span>
                  </div>

                  <span className="font-bold text-[#13382c] group-hover:text-[#c49d68] flex items-center gap-1">
                    قراءة المزيد
                    <ArrowLeft className="w-3.5 h-3.5 group-hover:-translate-x-1 transition-transform" />
                  </span>
                </div>
              </div>
            </Link>
          ))}
        </div>

      </div>
    </section>
  );
}
