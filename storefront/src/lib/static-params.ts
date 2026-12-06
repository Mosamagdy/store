/** Next.js Cache Components require ≥1 static param when using generateStaticParams. */
export const BUILD_STATIC_PLACEHOLDER = '__build_validation__';

export function ensureStaticParams<T extends { slug: string }>(rows: T[]): T[] {
  if (rows.length > 0) return rows;
  return [{ slug: BUILD_STATIC_PLACEHOLDER } as T];
}

export function isBuildPlaceholder(slug: string): boolean {
  return slug === BUILD_STATIC_PLACEHOLDER;
}