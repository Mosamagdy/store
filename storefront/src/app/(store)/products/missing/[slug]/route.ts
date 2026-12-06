import { SITE_BRAND } from '@/lib/brand';

/**
 * R4-0001: never-existed product slug — real HTTP 404 (not soft-200).
 * Route Handler so cacheComponents cannot overwrite the status with 200.
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug: raw } = await context.params;
  const slug = decodeURIComponent(raw);
  const safe = escapeHtml(slug);
  const html = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8"/>
  <meta name="robots" content="noindex, nofollow"/>
  <meta name="viewport" content="width=device-width, initial-scale=1"/>
  <title>المنتج غير موجود | ${escapeHtml(SITE_BRAND.titleSuffixAr)}</title>
  <style>
    body{margin:0;font-family:system-ui,sans-serif;background:#fbf9f5;color:#13382c;text-align:center;padding:6rem 1rem}
    p{color:#596b60}.cta{display:inline-flex;margin-top:2rem;padding:.75rem 1.5rem;border-radius:999px;background:#13382c;color:#fff;text-decoration:none;font-weight:700;font-size:.875rem}
  </style>
</head>
<body>
  <p>404 — غير موجود</p>
  <h1>لم نعثر على هذا المنتج</h1>
  <p>لا يوجد منتج بالمعرّف «${safe}» في ${escapeHtml(SITE_BRAND.legalName)}.</p>
  <a class="cta" href="/products">العودة للمنتجات</a>
</body>
</html>`;

  return new Response(html, {
    status: 404,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'x-robots-tag': 'noindex, nofollow',
      'cache-control': 'private, no-store',
    },
  });
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}
