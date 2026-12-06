/** Join origin + path without double-prefixing absolute http(s)/data URLs (QA-0076). */
export function absoluteUrl(origin: string, pathOrUrl?: string | null): string {
  if (!pathOrUrl) return origin.replace(/\/$/, '');
  if (/^https?:\/\//i.test(pathOrUrl) || pathOrUrl.startsWith('data:')) {
    return pathOrUrl;
  }
  const base = origin.replace(/\/$/, '');
  const path = pathOrUrl.startsWith('/') ? pathOrUrl : `/${pathOrUrl}`;
  return `${base}${path}`;
}
