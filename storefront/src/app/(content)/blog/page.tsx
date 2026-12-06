import React from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import Image from 'next/image';
import { marketingService } from '@/lib/api';
import { BookOpen, Clock, Calendar, ArrowLeft } from 'lucide-react';

export const metadata: Metadata = {
  title: 'المدونة الطبية والنصائح العلمية للتخسيس والعناية',
  description: 'مقالات وإرشادات موثوقة من نخبة من الأطباء والمتخصصين في التغذية العلاجية، نحت القوام، والعناية بالبشرة.',
};

export const instant = false;

export default async function BlogPage() {
  const articles = await marketingService.getBlogArticles();

  return (
    <div className="py-12 bg-[#fbf9f5]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
        
        {/* Banner */}
        <div className="text-center max-w-2xl mx-auto space-y-3">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#13382c]/10 text-[#13382c] text-xs font-bold">
            <BookOpen className="w-4 h-4 text-[#c49d68]" />
            <span>المدونة الطبية الرسمية</span>
          </div>
          <h1 className="text-3xl sm:text-4xl font-black text-[#13382c]">
            نصائح وإرشادات طبية لرشاقتكِ وجمالكِ
          </h1>
          <p className="text-xs sm:text-sm text-[#596b60]">
            أبحاث علمية مبسطة وإرشادات صيدلانية معتمدة لمساعدتكِ في كل خطوة نحو الجسم المثالي
          </p>
        </div>

        {/* 
          Responsive Grid:
          - Mobile: col-12 (grid-cols-1)
          - Tablet: col-6 (md:grid-cols-2)
          - Desktop: lg:grid-cols-2 or 3
        */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-2 gap-8">
          {articles.map((article) => (
            <Link
              key={article.id}
              href={`/blog/${article.slug}`}
              className="group flex flex-col bg-white rounded-3xl border border-[#e5ded3] overflow-hidden hover:border-[#c49d68] hover:shadow-xl transition-all duration-300"
            >
              <div className="relative w-full aspect-16/9 bg-[#f4efe6] overflow-hidden">
                <Image
                  src={article.coverImage}
                  alt={article.title}
                  fill
                  sizes="(max-width: 768px) 100vw, 600px"
                  className="object-cover group-hover:scale-105 transition-transform duration-500"
                />
                <span className="absolute top-4 right-4 px-3 py-1 rounded-full bg-[#13382c] text-white text-xs font-bold">
                  {article.category}
                </span>
              </div>

              <div className="p-6 flex-1 flex flex-col justify-between space-y-4">
                <div className="space-y-2">
                  <div className="flex items-center gap-3 text-xs text-[#596b60]">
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

                  <h2 className="text-lg font-black text-[#13382c] group-hover:text-[#c49d68] transition">
                    {article.title}
                  </h2>

                  <p className="text-xs sm:text-sm text-[#596b60] leading-relaxed line-clamp-2">
                    {article.excerpt}
                  </p>
                </div>

                <div className="pt-4 border-t border-[#f4efe6] flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <div className="relative w-7 h-7 rounded-full overflow-hidden bg-neutral-200">
                      <Image
                        src={article.author.avatar}
                        alt={article.author.name}
                        fill
                        sizes="28px"
                        className="object-cover"
                      />
                    </div>
                    <div>
                      <div className="font-bold text-[#1a241f] text-xs">
                        {article.author.name}
                      </div>
                      <div className="text-[10px] text-neutral-400">
                        {article.author.role}
                      </div>
                    </div>
                  </div>

                  <span className="font-bold text-[#13382c] group-hover:text-[#c49d68] flex items-center gap-1">
                    قراءة المقال
                    <ArrowLeft className="w-3.5 h-3.5 group-hover:-translate-x-1 transition-transform" />
                  </span>
                </div>
              </div>
            </Link>
          ))}
        </div>

      </div>
    </div>
  );
}
