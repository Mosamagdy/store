/**
 * Single brand constant for the storefront.
 * Decision (PROGRESS.md): Elixir / إكسير (Elixir Labs) — matches header/footer/home.
 * Retired storefront brand names must not be reintroduced.
 */
export const SITE_BRAND = {
  nameEn: 'Elixir',
  nameAr: 'إكسير',
  legalName: 'Elixir Labs',
  titleSuffixAr: 'إكسير',
  titleSuffixEn: 'Elixir',
} as const;

export function siteUrl(): string {
  const raw = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (raw) {
    // Loopback refusal lives in next.config.ts at build time (see api-config note).
    return raw.replace(/\/+$/, '');
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('NEXT_PUBLIC_SITE_URL is required in production');
  }
  return 'http://localhost:3000';
}
