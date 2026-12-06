import { ChangeDetectionStrategy, Component } from '@angular/core';

@Component({
  selector: 'app-overselling-guard',
  standalone: true,
  imports: [],
  templateUrl: './overselling-guard.component.html',
  styleUrl: './overselling-guard.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class OversellingGuardComponent {
  /**
   * Static explanatory banner about behaviour that is genuinely implemented
   * server-side (see `cart.service` InsufficientStockException and
   * `expire-unpaid-orders.job`).
   *
   * It used to also render a warehouse temperature ("3.8°C (مطابقة)") and
   * humidity ("44%") plus an on/off switch. This API has no sensor feed and no
   * guard flag, so those inputs were unreadable decoration and have been
   * deleted rather than left showing a permanent placeholder.
   */
}
