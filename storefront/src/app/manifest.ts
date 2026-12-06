import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'إكسير - صيدلانيات الطبيعة',
    short_name: 'إكسير',
    description: 'معمل إكسير المتخصص في تركيبات العناية الطبيعية والتخسيس الموضعي المصنوعة بأعلى معايير الاستخلاص الصيدلاني.',
    start_url: '/',
    display: 'standalone',
    background_color: '#FAF8F5',
    theme_color: '#0f281e',
    icons: [
      {
        src: '/png.webp',
        sizes: '192x192',
        type: 'image/webp',
      },
      {
        src: '/png.webp',
        sizes: '512x512',
        type: 'image/webp',
      },
    ],
  };
}
