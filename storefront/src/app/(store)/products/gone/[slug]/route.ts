import { SITE_BRAND } from '@/lib/brand';

/**
 * QA-0003 / R4-0001: soft-deleted product document.
 * Must be a Route Handler (not a prerendered page) so the HTTP status stays 410
 * under `cacheComponents` — proxy rewrite `{ status: 410 }` is overwritten by
 * a prerendered page's stored 200 (Next.js #101590).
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
  <title>المنتج لم يعد متاحاً | ${escapeHtml(SITE_BRAND.titleSuffixAr)}</title>
  <style>
    body{margin:0;font-family:system-ui,sans-serif;background:#fbf9f5;color:#13382c;text-align:center;padding:6rem 1rem}
    p{color:#596b60}.cta{display:inline-flex;margin-top:2rem;padding:.75rem 1.5rem;border-radius:999px;background:#13382c;color:#fff;text-decoration:none;font-weight:700;font-size:.875rem}
  </style>
</head>
<body>
  <p>410 — لم يعد متاحاً</p>
  <h1>المنتج لم يعد في الكتالوج</h1>
  <p>«${safe}» أُزيل من متجر ${escapeHtml(SITE_BRAND.nameAr)}. تصفحي بدائلنا الحالية من ${escapeHtml(SITE_BRAND.legalName)}.</p>
  <a class="cta" href="/products">العودة للمنتجات</a>
</body>
</html>`;

  return new Response(html, {
    status: 410,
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
