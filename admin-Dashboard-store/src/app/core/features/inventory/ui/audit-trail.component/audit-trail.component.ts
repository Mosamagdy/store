import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { LedgerEntry } from '../../../../models/interfaces/inventory.interface';
import { movementReasonLabel } from '../../../../services/catalog.rules';

@Component({
  selector: 'app-audit-trail',
  standalone: true,
  imports: [DatePipe],
  templateUrl: './audit-trail.component.html',
  styleUrl: './audit-trail.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AuditTrailComponent {
  /**
   * Rows of `StockMovement` — the append-only ledger the backend writes on every
   * stock change. The section used to render only the movements the current
   * browser session had made, which is why the ledger looked empty on a fresh
   * load and why "تصفية السجل" had no handler at all.
   */
  readonly entries = input.required<LedgerEntry[]>();
  readonly loading = input<boolean>(false);

  readonly typeFilter = signal<string>('all');

  /** Only the types actually present, so the select never offers a phantom filter. */
  readonly availableTypes = computed<string[]>(() => [
    ...new Set(this.entries().map((e) => e.type)),
  ]);

  readonly visible = computed<LedgerEntry[]>(() => {
    const filter = this.typeFilter();
    const list = filter === 'all' ? this.entries() : this.entries().filter((e) => e.type === filter);
    return list.slice(0, 8);
  });

  reasonLabel(entry: LedgerEntry): string {
    return movementReasonLabel(entry.reasonCode);
  }

  tone(entry: LedgerEntry): 'ok' | 'warn' {
    return entry.quantityDelta >= 0 ? 'ok' : 'warn';
  }

  onFilter(event: Event): void {
    this.typeFilter.set((event.target as HTMLSelectElement).value);
  }

  printReport(): void {
    window.print();
  }
}
