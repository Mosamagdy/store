import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { InventoryInterface } from '../../../../models/interfaces/inventory.interface';
import { DecimalPipe } from '@angular/common';

@Component({
  selector: 'app-inventory-stats',
  standalone: true,
  imports: [DecimalPipe],
  templateUrl: './inventory-stats.component.html',
  styleUrl: './inventory-stats.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class InventoryStatsComponent {
  /**
   * `GET /admin/inventory/summary`, i.e. the whole catalogue. This used to be a
   * client-side aggregation of whatever rows the browser happened to hold, which
   * reported one page of a paginated table as the state of the warehouse.
   */
  readonly stats = input.required<InventoryInterface | null>();
  /** Keeps "still computing" apart from "the summary endpoint failed". */
  readonly loading = input<boolean>(false);

  readonly lowAndOutOfStock = computed(() => {
    const s = this.stats();
    return s ? s.lowStock + s.outOfStock : 0;
  });

  /** Integer piastres in, EGP out — the project-wide money convention. */
  readonly stockValueEgp = computed(() => Math.round((this.stats()?.stockValueCents ?? 0) / 100));
}
