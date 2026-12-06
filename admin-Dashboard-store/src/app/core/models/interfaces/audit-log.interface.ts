/**
 * One row of the backend `AuditLog` table (`GET /admin/audit-logs`).
 *
 * The API deliberately returns the *names* of the fields a change touched rather
 * than the before/after snapshots it stores, so nothing here can leak a price,
 * a stock level or a customer address into a list view.
 */
export interface AuditLogEntry {
  id: string;
  /** ISO-8601 instant the change was written. */
  at: string;
  entity: string;
  entityId: string;
  /** `CREATE` | `UPDATE` | `DUPLICATE` | `PROMO` | `STATUS:LIVE` | `BULK:archive` | ... */
  action: string;
  actorType: string;
  /** Display name of the admin, or null when the actor was a job/system. */
  actor: string | null;
  changedFields: string[];
}
