import { MetadataRoute } from 'next';
import { catalogService, marketingService } from '@/lib/api';
import { siteUrl } from '@/lib/brand';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = siteUrl();

  const [slugRows, categories, articles] = await Promise.all([
    catalogService.listProductSlugs().catch(() => [] as { slug: string; updatedAt: string }[]),
    catalogService.getCategories(),
    marketingService.getBlogArticles(),
  ]);

  const productUrls: MetadataRoute.Sitemap = slugRows.map((row) => ({
    url: `${baseUrl}/products/${row.slug}`,
    lastModified: row.updatedAt ? new Date(row.updatedAt) : new Date(),
    changeFrequency: 'daily',
    priority: 0.9,
  }));

  const categoryUrls: MetadataRoute.Sitemap = categories.map((cat) => ({
    url: `${baseUrl}/categories/${cat.slug}`,
    lastModified: new Date(),
    changeFrequency: 'weekly',
    priority: 0.8,
  }));

  const articleUrls: MetadataRoute.Sitemap = articles.map((article) => ({
    url: `${baseUrl}/blog/${article.slug}`,
    lastModified: new Date(article.publishedAt),
    changeFrequency: 'monthly',
    priority: 0.7,
  }));

  return [
    {
      url: baseUrl,
      lastModified: new Date(),
      changeFrequency: 'daily',
      priority: 1.0,
    },
    {
      url: `${baseUrl}/products`,
      lastModified: new Date(),
      changeFrequency: 'daily',
      priority: 0.9,
    },
    {
      url: `${baseUrl}/blog`,
      lastModified: new Date(),
      changeFrequency: 'weekly',
      priority: 0.8,
    },
    ...productUrls,
    ...categoryUrls,
    ...articleUrls,
  ];
}