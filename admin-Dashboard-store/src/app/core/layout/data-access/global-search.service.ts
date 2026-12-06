import { Injectable, DestroyRef, computed, inject, signal } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Router } from '@angular/router';
import { Subject, Subscription, debounceTime, distinctUntilChanged, switchMap } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { SearchHit, SearchMeta } from '../../models/interfaces/search.interface';

/** What the header box waits for before asking the server anything. */
const DEBOUNCE_MS = 250;
/** `SearchService` returns nothing shorter than this, so neither do we ask. */
export const MIN_SEARCH_LENGTH = 2;
/** Hits per entity, matching the backend default. */
const PER_TYPE = 5;
/** `SearchQueryDto` caps the term at 120 characters, and says so with a 400. */
export const MAX_SEARCH_LENGTH = 120;

/**
 * The header's global search box.
 *
 * The template has always had this input; nothing was ever typed into it that
 * reached a server. Now one debounced request goes to `GET /admin/search`, which
 * answers with hits that each carry the SPA route they live on, so selecting a
 * row navigates to the entity page already filtered to that record.
 *
 * In-flight requests are superseded (`switchMap`), not stacked: the answer that
 * renders is always the answer to the term in the box.
 */
@Injectable({ providedIn: 'root' })
export class GlobalSearchService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly typed = new Subject<string>();

  private readonly _term = signal<string>('');
  private readonly _hits = signal<SearchHit[]>([]);
  private readonly _meta = signal<SearchMeta | null>(null);
  private readonly _searching = signal<boolean>(false);
  private readonly _error = signal<string | null>(null);
  private readonly _open = signal<boolean>(false);

  readonly term = this._term.asReadonly();
  readonly hits = this._hits.asReadonly();
  readonly meta = this._meta.asReadonly();
  readonly searching = this._searching.asReadonly();
  readonly error = this._error.asReadonly();
  readonly open = this._open.asReadonly();

  /** True while the term is too short to query — the panel says so instead of "no results". */
  readonly tooShort = computed(
    () => this._term().trim().length > 0 && this._term().trim().length < MIN_SEARCH_LENGTH,
  );
  /** Rejected before the request, because the server would reject it after. */
  readonly tooLong = computed(() => this._term().trim().length > MAX_SEARCH_LENGTH);
  readonly hasHits = computed(() => this._hits().length > 0);
  /** Only a finished, answered, empty search is worth an empty state. */
  readonly isEmpty = computed(
    () =>
      !this._searching() &&
      !this._error() &&
      !this.tooShort() &&
      !this.tooLong() &&
      this._term().trim().length >= MIN_SEARCH_LENGTH &&
      !this.hasHits(),
  );

  constructor() {
    const sub: Subscription = this.typed
      .pipe(
        debounceTime(DEBOUNCE_MS),
        distinctUntilChanged(),
        switchMap((term) => {
          const q = term.trim();
          if (q.length < MIN_SEARCH_LENGTH || q.length > MAX_SEARCH_LENGTH) {
            this._hits.set([]);
            this._meta.set(null);
            this._searching.set(false);
            return [];
          }
          this._searching.set(true);
          this._error.set(null);
          const params = new HttpParams().set('q', q).set('perType', PER_TYPE.toString());
          return this.http.get<{ data: SearchHit[]; meta: SearchMeta }>(
            `${environment.apiUrl}/admin/search`,
            { params },
          );
        }),
      )
      .subscribe({
        next: (res) => {
          if (!res) return;
          this._hits.set(res.data ?? []);
          this._meta.set(res.meta ?? null);
          this._searching.set(false);
        },
        error: (err) => {
          this._hits.set([]);
          this._meta.set(null);
          this._searching.set(false);
          this._error.set(
            err?.error?.error?.message || 'تعذّر تنفيذ البحث، تحقق من الاتصال.',
          );
        },
      });

    this.destroyRef.onDestroy(() => sub.unsubscribe());
  }

  /** Every keystroke funnels here; the debounce and the cancel live above. */
  search(term: string): void {
    this._term.set(term);
    this._open.set(term.trim().length > 0);
    this.typed.next(term);
  }

  openPanel(): void {
    if (this._term().trim().length > 0) this._open.set(true);
  }

  close(): void {
    this._open.set(false);
  }

  /** Walks away from the box: closes the panel and drops the pending term. */
  reset(): void {
    this._term.set('');
    this._hits.set([]);
    this._meta.set(null);
    this._error.set(null);
    this._searching.set(false);
    this._open.set(false);
    this.typed.next('');
  }

  select(hit: SearchHit): void {
    // The route comes from the server, so the client never guesses how a record
    // is addressed on another page.
    this.close();
    this.router.navigateByUrl(hit.route);
  }
}
