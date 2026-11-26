/** Images are displayed by the storefront. Everything else is downloaded. */
const INLINE_IMAGE = /\.(webp|jpe?g|png|gif)$/i;

/**
 * QA-0048: nosniff on every upload, and Content-Disposition: attachment for
 * anything that is not a re-encoded image (pdf/csv/json and unknown bytes).
 */
export function uploadStaticHeaders(filePath: string): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Content-Type-Options': 'nosniff',
  };
  if (!INLINE_IMAGE.test(filePath)) {
    headers['Content-Disposition'] = 'attachment';
  }
  return headers;
}
