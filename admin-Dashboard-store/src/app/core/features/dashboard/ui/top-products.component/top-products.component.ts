import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { TopProductRow } from '../../data-access/dashboard.service';

/**
 * The API's own `GROUP BY product` ranking of the selected window.
 *
 * Rank is the row order returned by the server (`ORDER BY sum(quantity) DESC`),
 * not a number the browser assigns to whatever it happened to sort locally.
 */
@Component({
  selector: 'app-top-products',
  standalone: true,
  imports: [DecimalPipe, RouterLink],
  templateUrl: './top-products.component.html',
  styleUrl: './top-products.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TopProductsComponent {
  readonly products = input.required<TopProductRow[] | null>();
  readonly loading = input<boolean>(false);
  readonly error = input<string | null>(null);

  readonly rows = computed(() => this.products() ?? []);

  /** Integer piastres in, whole EGP out. */
  egp(cents: number): number {
    return Math.round(cents / 100);
  }
}
