import { Injectable, computed, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, catchError, finalize, map, of, tap } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { queryParams } from '../../shared/utils/query-params';
import {
  AdminInboxMeta,
  AdminNotificationRow,
} from '../../models/interfaces/admin-notification.interface';

export type InboxStateFilter = 'all' | 'unread';

/** Rows per page in the bell dropdown — the inbox is a locator, not a table. */
const INBOX_PAGE_LIMIT = 15;

/**
 * The header bell: unread count, inbox page, mark-read.
 *
 * Three rules this store follows, because the bell used to break all of them:
 *
 * 1. The badge is never a decoration. It holds the number `GET
 *    /admin/notifications/unread-count` answered, or `null` — which the header
 *    renders as "غير متاح". A hardcoded `1` and a stale number both look like a
 *    live feed to the admin.
 * 2. Rows only come from the server. An empty inbox renders as an empty inbox:
 *    the table is written by notification drivers when a domain event happens,
 *    so nothing to read is real information, not a bug.
 * 3. Marking read is a server write. The local row flips only after the `PATCH`
 *    succeeds, so the dot cannot disagree with the database.
 */
@Injectable({ providedIn: 'root' })
export class AdminInboxService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = `${environment.apiUrl}/admin/notifications`;

  private readonly _unreadCount = signal<number | null>(null);
  private readonly _rows = signal<AdminNotificationRow[]>([]);
  private readonly _meta = signal<AdminInboxMeta | null>(null);
  private readonly _filter = signal<InboxStateFilter>('all');
  private readonly _listLoading = signal<boolean>(false);
  private readonly _listError = signal<string | null>(null);
  private readonly _countError = signal<boolean>(false);
  /** When the badge last held a server answer, so "live" is a dated claim. */
  private readonly _lastCountAt = signal<string | null>(null);

  readonly unreadCount = this._unreadCount.asReadonly();
  readonly rows = this._rows.asReadonly();
  readonly meta = this._meta.asReadonly();
  readonly filter = this._filter.asReadonly();
  readonly listLoading = this._listLoading.asReadonly();
  readonly listError = this._listError.asReadonly();
  readonly countError = this._countError.asReadonly();
  readonly lastCountAt = this._lastCountAt.asReadonly();

  readonly hasUnread = computed(() => (this._unreadCount() ?? 0) > 0);
  /** `null` count means the question could not be asked, not that it is zero. */
  readonly countUnavailable = computed(
    () => this._unreadCount() === null && this._countError(),
  );

  /** Cheap poll for the header. Failures surface as `countUnavailable`. */
  refreshUnreadCount(): Observable<number | null> {
    return this.http
      .get<{ data: { unreadCount: number } }>(`${this.apiUrl}/unread-count`)
      .pipe(
        map((res) => res?.data?.unreadCount ?? null),
        tap((count) => {
          if (count !== null) {
            this._unreadCount.set(count);
            this._countError.set(false);
            this._lastCountAt.set(new Date().toISOString());
          }
        }),
        catchError(() => {
          this._unreadCount.set(null);
          this._countError.set(true);
          return of(null);
        }),
      );
  }

  /** First page of the inbox for the current filter. */
  loadInbox(): Observable<AdminNotificationRow[] | null> {
    this._listLoading.set(true);
    this._listError.set(null);

    // `all` is the UI's "no filter", and the DTO's own default, so it is not sent.
    const params = queryParams({ page: 1, limit: INBOX_PAGE_LIMIT, state: this._filter() });

    return this.http
      .get<{ data: AdminNotificationRow[]; meta: AdminInboxMeta }>(this.apiUrl, {
        params,
      })
      .pipe(
        map((res) => ({ rows: res?.data ?? [], meta: res?.meta ?? null })),
        map((payload) => {
          this._rows.set(payload.rows);
          this._meta.set(payload.meta);
          // The list call already counted the unread rows, so the badge refreshes
          // with the same answer instead of costing a second request.
          if (payload.meta) this._unreadCount.set(payload.meta.unreadCount);
          return payload.rows;
        }),
        catchError((err) => {
          // A failed list never keeps the previous page on screen as if it were
          // the fresh one.
          this._rows.set([]);
          this._meta.set(null);
          this._listError.set(
            err?.error?.error?.message || 'تعذّر تحميل صندوق الإشعارات من الخادم.',
          );
          return of(null);
        }),
        finalize(() => this._listLoading.set(false)),
      );
  }

  setFilter(filter: InboxStateFilter): Observable<AdminNotificationRow[] | null> {
    if (filter === this._filter()) return of(this._rows());
    this._filter.set(filter);
    return this.loadInbox();
  }

  /** Server write first; the dot only moves when the database agrees. */
  markRead(id: string): Observable<AdminNotificationRow | null> {
    return this.http
      .patch<{ data: AdminNotificationRow }>(`${this.apiUrl}/${id}/read`, {})
      .pipe(
        map((res) => res?.data ?? null),
        tap((row) => {
          if (!row) return;
          // The badge moves only for a real unread → read transition: an
          // already-read row answers with the same row and must not subtract.
          const previous = this._rows().find((r) => r.id === row.id);
          this._rows.update((rows) => rows.map((r) => (r.id === row.id ? row : r)));
          if (previous && !previous.isRead && row.isRead) {
            this._unreadCount.update((n) => (n === null ? n : Math.max(0, n - 1)));
          }
        }),
        catchError(() => of(null)),
      );
  }

  markAllRead(): Observable<number | null> {
    return this.http
      .patch<{ data: { updated: number } }>(`${this.apiUrl}/read-all`, {})
      .pipe(
        map((res) => res?.data?.updated ?? 0),
        tap(() => {
          this._rows.update((rows) => rows.map((r) => ({ ...r, isRead: true })));
          this._unreadCount.set(0);
          this._meta.update((m) => (m ? { ...m, unreadCount: 0 } : m));
        }),
        catchError(() => of(null)),
      );
  }

  /**
   * `POST /admin/notifications/scan-low-stock`: re-reads live stock and raises an
   * alert for every SKU at or below its own threshold. The driver de-duplicates
   * rows the admin has not dismissed yet, so pressing twice cannot double the
   * inbox.
   */
  scanLowStock(): Observable<{ candidates: number; dispatched: number } | null> {
    return this.http
      .post<{ data: { candidates: number; dispatched: number } }>(
        `${this.apiUrl}/scan-low-stock`,
        {},
      )
      .pipe(
        map((res) => res?.data ?? null),
        catchError(() => of(null)),
      );
  }
}
