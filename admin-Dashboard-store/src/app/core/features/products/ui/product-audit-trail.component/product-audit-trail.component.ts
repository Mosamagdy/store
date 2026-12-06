import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { DatePipe } from '@angular/common';
import { AuditLogEntry } from '../../../../models/interfaces/audit-log.interface';
import {
  auditActionLabel,
  auditActionTone,
  auditActorName,
  auditFieldsText,
  describeAudit,
} from '../../../../services/catalog.rules';

@Component({
  selector: 'app-product-audit-trail',
  standalone: true,
  imports: [DatePipe],
  templateUrl: './product-audit-trail.component.html',
  styleUrl: './product-audit-trail.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProductAuditTrailComponent {
  /**
   * Recent `AuditLog` rows for the Product entity (`GET /admin/audit-logs`).
   * The panel used to receive an array that nothing ever wrote to, so it was
   * permanently empty while the database held hundreds of real entries.
   */
  readonly entries = input.required<AuditLogEntry[]>();
  readonly loading = input<boolean>(false);

  /** Wording lives in `catalog.rules`; the template only places it. */
  actionLabel(entry: AuditLogEntry): string {
    return auditActionLabel(entry.action);
  }

  actor(entry: AuditLogEntry): string {
    return auditActorName(entry);
  }

  fields(entry: AuditLogEntry): string {
    return auditFieldsText(entry);
  }

  tone(entry: AuditLogEntry): 'info' | 'warn' | 'ok' {
    return auditActionTone(entry.action);
  }

  describe(entry: AuditLogEntry): string {
    return describeAudit(entry);
  }
}
