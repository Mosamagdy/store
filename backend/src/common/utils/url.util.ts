/**
 * Slash-safe URL joining.
 *
 * The gateway stores the callback addresses we hand it verbatim, so a doubled
 * slash (`https://host//api/v1/...`) or a missing one is a 404 on someone else's
 * server that looks like "our webhook never fired". Operators write `APP_URL`
 * and `FRONTEND_URL` with or without a trailing slash and `API_PREFIX` with or
 * without a leading one, so the joining rule is centralised here instead of
 * being spelled out with template strings at each call site.
 */

/** Strips trailing slashes without touching the protocol's `//`. */
const trimEnd = (value: string): string => value.replace(/\/+$/, '');
const trimSlashes = (value: string): string =>
  value.trim().replace(/^\/+/, '').replace(/\/+$/, '');

/**
 * Joins a base URL and path segments with exactly one separator between each
 * non-empty part. Query strings are not supported here by design: they belong
 * to `URLSearchParams` at the call site, where encoding is handled properly.
 */
export function joinUrl(base: string, ...segments: string[]): string {
  const path = segments.map(trimSlashes).filter(Boolean).join('/');
  const root = trimEnd(base.trim());
  return path ? `${root}/${path}` : root;
}

/**
 * Adds query parameters to a URL without assuming anything about the base:
 * an existing `?` is preserved, values are percent-encoded.
 */
export function withQuery(
  url: string,
  params: Record<string, string | number | undefined>,
): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined) continue;
    search.set(key, String(value));
  }
  const text = search.toString();
  if (!text) return url;
  return `${url}${url.includes('?') ? '&' : '?'}${text}`;
}
