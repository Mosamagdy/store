import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { LedgerEntry } from '../../../../models/interfaces/inventory.interface';
import { movementReasonLabel } from '../../../../services/catalog.rules';

/**
 * The newest rows of the real stock ledger (`GET /admin/inventory/movements`).
 *
 * The panel used to promise columns the API does not have — an actor name and a
 * per-movement "completed / pending / flagged" status. Neither exists on a
 * `StockMovement`, so neither is shown; what is shown is what the database holds:
 * direction, reason code, resulting balance and time.
 */
@Component({
  selector: 'app-recent-inventory-table',
  standalone: true,
  imports: [DatePipe, RouterLink],
  templateUrl: './recent-inventory-table.component.html',
  styleUrl: './recent-inventory-table.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RecentInventoryTableComponent {
  readonly rows = input.required<LedgerEntry[] | null>();
  readonly loading = input<boolean>(false);
  readonly error = input<string | null>(null);

  reasonLabel(reasonCode: string): string {
    return movementReasonLabel(reasonCode);
  }
}
