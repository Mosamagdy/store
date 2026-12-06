import { HttpParams } from '@angular/common/http';

/**
 * One rule for turning a filter object into a query string.
 *
 * Every admin list page used to own a version of "skip what is not a filter",
 * and the versions disagreed: `order-admin.service` dropped `'all'`, the
 * products and inventory builders dropped it by only reaching for it inside an
 * `if`, and a builder that forgets `''` sends `?q=` to a server that reads that
 * as a search term and answers with nothing.
 *
 * `undefined`, `null`, `''` and `'all'` are the values a filter cannot mean, so
 * they never reach the wire. `0` and `false` do reach it — they are decisions,
 * not absences. A `Date` is sent as ISO: the admin DTOs validate their dates with
 * `@IsDateString`, and `String(new Date())` produces `Sun Nov 01 2026…`, which is
 * a 400 the caller would have to read the network log to understand.
 */
export function queryParams(source: Record<string, unknown>): HttpParams {
  let params = new HttpParams();
  for (const [key, value] of Object.entries(source)) {
    if (value === undefined || value === null || value === '' || value === 'all') {
      continue;
    }
    params = params.set(key, value instanceof Date ? value.toISOString() : String(value));
  }
  return params;
}
