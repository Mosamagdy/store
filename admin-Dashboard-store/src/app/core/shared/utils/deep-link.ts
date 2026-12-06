import { DestroyRef } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { Observable, distinctUntilChanged, map } from 'rxjs';

/**
 * The `?q=` a list page was opened with, and every later change to it.
 *
 * Both the header search and the dashboard widgets link
 * `/products?q=SKU`, `/orders?q=ORD-…`, `/customers?q=email`. A page that
 * ignored the parameter answered the admin with an unfiltered list behind a
 * link that promised one row, so each list page feeds its own search box from
 * this stream and sends the term to the API as its `q` filter.
 *
 * The stream emits the current value first and then only on real changes, so a
 * subscriber loads exactly once per navigation and never re-reads a page
 * because some other query parameter moved.
 */
export function searchTermFromUrl(
  route: ActivatedRoute,
  destroyRef: DestroyRef,
): Observable<string> {
  return route.queryParamMap.pipe(
    map((params) => params.get('q') ?? ''),
    distinctUntilChanged(),
    takeUntilDestroyed(destroyRef),
  );
}
