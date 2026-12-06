import { MetadataRoute } from 'next';
import { siteUrl } from '@/lib/brand';

export default function robots(): MetadataRoute.Robots {
  const baseUrl = siteUrl();

  return {
    rules: [
      {
        userAgent: '*',
        allow: '/',
        disallow: ['/account', '/account/', '/api/', '/checkout', '/checkout/', '/cart', '/cart/'],
      },
      {
        userAgent: '*',
        disallow: ['/*?*q=*', '/*?*search=*', '/products?*'],
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}