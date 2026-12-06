import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { CatalogStats } from '../../../../models/interfaces/product.interface';
import { DecimalPipe } from '@angular/common';

@Component({
  selector: 'app-product-stats',
  standalone: true,
  imports: [DecimalPipe],
  templateUrl: './product-stats.component.html',
  styleUrl: './product-stats.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProductStatsComponent {
  /**
   * `GET /admin/products/stats`, i.e. counts over the whole catalogue. This used
   * to be a client-side tally of the rows the browser happened to hold, which
   * reported one page of a paginated table as the state of the store — and it
   * carried two hard-coded zeros for figures the API never exposed.
   */
  readonly stats = input.required<CatalogStats | null>();
  /** So "not loaded yet" and "could not be loaded" never render as the same message. */
  readonly loading = input<boolean>(false);

  readonly marketValueEgp = computed(() => Math.round((this.stats()?.marketValueCents ?? 0) / 100));

  readonly notReady = computed(() => this.stats() === null);
}
