export type Lang = 'ar' | 'en';

export function resolveLang(raw: string | undefined | null): Lang {
  return raw === 'ar' ? 'ar' : 'en';
}

/** Pick the localized name from entities carrying nameAr/nameEn. */
export function localized(
  entity: { nameAr?: string | null; nameEn?: string | null },
  lang: Lang,
): string {
  if (lang === 'ar') return entity.nameAr || entity.nameEn || '';
  return entity.nameEn || entity.nameAr || '';
}

/** Pick any localized pair (description, etc.). */
export function localizedField(
  entity: Record<string, unknown>,
  base: string,
  lang: Lang,
): string {
  const key = `${base}${lang === 'ar' ? 'Ar' : 'En'}`;
  const alt = `${base}${lang === 'ar' ? 'En' : 'Ar'}`;
  return (entity[key] as string) ?? (entity[alt] as string) ?? '';
}
