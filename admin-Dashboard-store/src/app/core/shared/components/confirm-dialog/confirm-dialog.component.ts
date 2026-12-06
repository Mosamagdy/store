import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

/**
 * Accessible confirmation modal. Parents own the open state and handle actions;
 * this host only renders copy and buttons.
 */
@Component({
  selector: 'app-confirm-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './confirm-dialog.component.html',
  styleUrl: './confirm-dialog.component.css',
})
export class ConfirmDialogComponent {
  readonly open = input(false);
  readonly title = input('تأكيد الإجراء');
  readonly message = input('');
  readonly detail = input<string | null>(null);
  readonly confirmLabel = input('تأكيد');
  readonly cancelLabel = input('إلغاء');
  readonly secondaryLabel = input<string | null>(null);
  readonly danger = input(false);
  readonly busy = input(false);
  /** When false, only cancel/secondary buttons are shown (e.g. 409 archive offer). */
  readonly showConfirm = input(true);

  readonly confirmed = output<void>();
  readonly cancelled = output<void>();
  readonly secondary = output<void>();
}