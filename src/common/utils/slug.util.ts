/** URL-safe slug generation (ASCII-folded, kebab-case). */
export function slugify(input: string): string {
  const map: Record<string, string> = {
    '\u00E4': 'ae', '\u00F6': 'oe', '\u00FC': 'ue', '\u00DF': 'ss',
    '\u00C6': 'ae', '\u00D6': 'oe', '\u00DC': 'ue',
  };
  return input
    .toLowerCase()
    .split('')
    .map((c) => map[c] ?? c)
    .join('')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

/** Append -2, -3... until the slug is unique against the given taken set. */
export function uniqueSlug(base: string, taken: ReadonlySet<string>): string {
  let slug = slugify(base) || 'item';
  if (!taken.has(slug)) return slug;
  let i = 2;
  while (taken.has(`${slug}-${i}`)) i += 1;
  return `${slug}-${i}`;
}
