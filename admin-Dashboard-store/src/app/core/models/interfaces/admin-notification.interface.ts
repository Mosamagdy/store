/** `NotificationSeverity` in `prisma/schema.prisma` — three values, no others. */
export type AdminNotificationSeverity = 'INFO' | 'WARNING' | 'CRITICAL';

/**
 * One row of the admin inbox, mirrored field for field from
 * `AdminNotificationRow` in `admin-notifications.service.ts`.
 *
 * Rows only exist because a driver persisted a real domain event, so an empty
 * list is a genuine "nothing needs you right now", not a missing feature.
 */
export interface AdminNotificationRow {
  id: string;
  /** Stable event name, e.g. `ORDER_PLACED`, `LOW_STOCK`. */
  event: string;
  title: string;
  body: string | null;
  severity: AdminNotificationSeverity;
  /** SPA route the bell navigates to; `null` renders a plain, non-clickable row. */
  link: string | null;
  refType: string | null;
  refId: string | null;
  isRead: boolean;
  createdAt: string;
}

/** `meta` of `GET /admin/notifications`. */
export interface AdminInboxMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  unreadCount: number;
}
