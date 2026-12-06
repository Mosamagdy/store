import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import {
  OrderAdminItem,
  OrderAdminService,
} from '../data-access/order-admin.service';
import { NotificationService } from '../../../services/notification.service';
import { AuthService } from '../../../services/auth.service';
import { environment } from '../../../../../environments/environment';
import { orderStatusLabel, paymentStatusLabel } from '../../../services/order-status.rules';
import { searchTermFromUrl } from '../../../shared/utils/deep-link';
import { ConfirmDialogComponent } from '../../../shared/components/confirm-dialog/confirm-dialog.component';

const DESTRUCTIVE_STATUSES = new Set(['CANCELLED', 'REFUNDED']);

@Component({
  selector: 'app-orders',
  standalone: true,
  imports: [CommonModule, FormsModule, ConfirmDialogComponent],
  templateUrl: './orders.component.html',
  styleUrl: './orders.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class OrdersComponent implements OnInit {
  readonly orderAdminService = inject(OrderAdminService);
  private readonly notifications = inject(NotificationService);
  readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);

  readonly orders = this.orderAdminService.orders;
  readonly loading = this.orderAdminService.loading;
  readonly total = this.orderAdminService.total;
  readonly error = this.orderAdminService.error;

  readonly activeStatus = signal<string>('all');
  readonly expiringSoonOnly = signal(false);
  readonly searchTerm = signal<string>('');
  readonly selectedOrderIds = signal<Set<string>>(new Set());
  readonly bulkTargetStatus = signal<string>('');

  // Selected Order for Details Modal
  readonly selectedOrder = signal<OrderAdminItem | null>(null);

  // Selected Order for Shipping Modal
  readonly shippingModalOrder = signal<OrderAdminItem | null>(null);
  readonly carrier = signal<string>('أرامكس');
  readonly trackingNumber = signal<string>('');
  readonly isSavingShipping = signal<boolean>(false);

  // Action status notification
  readonly actionMessage = signal<string | null>(null);

  /** Confirm cancel / refund / bulk destructive status (QA-0061). */
  readonly statusConfirmOpen = signal(false);
  readonly statusConfirmTitle = signal('تأكيد الإجراء');
  readonly statusConfirmMessage = signal('');
  readonly statusConfirmBusy = signal(false);
  private pendingStatusChange: {
    kind: 'single' | 'bulk';
    order?: OrderAdminItem;
    to: string;
    ids?: string[];
  } | null = null;

  ngOnInit(): void {
    // The stream's first value is the `?q=` this page was opened with, so the
    // order number chosen in the header search filters the very first request
    // instead of being thrown away by an unfiltered one.
    searchTermFromUrl(this.route, this.destroyRef).subscribe((term) => {
      this.searchTerm.set(term);
      this.loadOrders();
    });
  }

  loadOrders(): void {
    this.orderAdminService
      .fetchOrders({
        status: this.activeStatus() === 'all' ? undefined : this.activeStatus(),
        paymentExpiringSoon: this.expiringSoonOnly() || undefined,
        q: this.searchTerm() || undefined,
        order: 'desc',
        limit: 50,
      })
      // The store records the failure and the global interceptor toasts it; a
      // handler here only stops the error from escaping the subscription.
      .subscribe({ error: () => {} });
  }

  /** Puts the filters back the way the URL asked for them. */
  retry(): void {
    this.loadOrders();
  }

  clearSearch(): void {
    this.searchTerm.set('');
    this.loadOrders();
  }

  onFilterStatus(status: string): void {
    this.activeStatus.set(status);
    this.loadOrders();
  }

  toggleExpiringSoon(): void {
    this.expiringSoonOnly.update((v) => !v);
    this.loadOrders();
  }

  toggleOrderSelect(id: string): void {
    const next = new Set(this.selectedOrderIds());
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.selectedOrderIds.set(next);
  }

  applyBulkStatus(): void {
    const ids = [...this.selectedOrderIds()];
    const to = this.bulkTargetStatus();
    if (ids.length === 0 || !to) return;
    if (to === 'REFUNDED' && !this.auth.canRefundOrders()) {
      this.notifications.warning('حساب الموظف لا يملك صلاحية الاسترداد.');
      return;
    }
    if (DESTRUCTIVE_STATUSES.has(to)) {
      this.pendingStatusChange = { kind: 'bulk', to, ids };
      this.statusConfirmTitle.set(to === 'REFUNDED' ? 'تأكيد الاسترداد' : 'تأكيد الإلغاء');
      this.statusConfirmMessage.set(
        `هل أنت متأكد من تطبيق حالة «${this.statusArabic(to)}» على ${ids.length} طلب محدد؟ لا يمكن التراجع بسهولة.`,
      );
      this.statusConfirmOpen.set(true);
      return;
    }
    this.executeBulkStatus(ids, to);
  }

  private executeBulkStatus(ids: string[], to: string): void {
    this.orderAdminService.bulkUpdateStatus(ids, to).subscribe({
      next: (res) => {
        this.statusConfirmBusy.set(false);
        this.closeStatusConfirm();
        this.notifications.success(`تم تحديث ${res.data.updated} طلب (فشل ${res.data.failed}).`);
        this.selectedOrderIds.set(new Set());
        this.loadOrders();
      },
      error: () => {
        this.statusConfirmBusy.set(false);
      },
    });
  }

  exportOrdersCsv(): void {
    const url = this.orderAdminService.exportCsvUrl({
      status: this.activeStatus() === 'all' ? undefined : this.activeStatus(),
      paymentExpiringSoon: this.expiringSoonOnly() || undefined,
      q: this.searchTerm() || undefined,
    });
    const token = this.auth.accessToken();
    fetch(url, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      credentials: environment.refreshCookieEnabled ? 'include' : 'same-origin',
    })
      .then((r) => r.blob())
      .then((blob) => {
        const objectUrl = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = objectUrl;
        link.download = `orders-${new Date().toISOString().slice(0, 10)}.csv`;
        link.click();
        URL.revokeObjectURL(objectUrl);
      })
      .catch(() => this.notifications.error('تعذّر تصدير الطلبات.'));
  }

  onSearch(): void {
    this.loadOrders();
  }

  onChangeStatus(order: OrderAdminItem, newStatus: string): void {
    if (!newStatus || newStatus === order.status) return;
    if (newStatus === 'REFUNDED' && !this.auth.canRefundOrders()) {
      this.notifications.warning('حساب الموظف لا يملك صلاحية الاسترداد.');
      return;
    }

    if (DESTRUCTIVE_STATUSES.has(newStatus)) {
      this.pendingStatusChange = { kind: 'single', order, to: newStatus };
      this.statusConfirmTitle.set(newStatus === 'REFUNDED' ? 'تأكيد الاسترداد' : 'تأكيد الإلغاء');
      this.statusConfirmMessage.set(
        `هل أنت متأكد من تغيير حالة الطلب #${order.orderNumber} إلى «${this.statusArabic(newStatus)}»؟`,
      );
      this.statusConfirmOpen.set(true);
      return;
    }

    this.executeStatusChange(order, newStatus);
  }

  confirmStatusChange(): void {
    const pending = this.pendingStatusChange;
    if (!pending) return;
    this.statusConfirmBusy.set(true);
    if (pending.kind === 'bulk' && pending.ids) {
      this.executeBulkStatus(pending.ids, pending.to);
      return;
    }
    if (pending.kind === 'single' && pending.order) {
      this.executeStatusChange(pending.order, pending.to);
    }
  }

  closeStatusConfirm(): void {
    this.statusConfirmOpen.set(false);
    this.statusConfirmBusy.set(false);
    this.pendingStatusChange = null;
  }

  private executeStatusChange(order: OrderAdminItem, newStatus: string): void {
    // Send the current status as `expectedFrom` for optimistic concurrency.
    this.orderAdminService.updateStatus(order.id, newStatus, order.status).subscribe({
      next: () => {
        this.statusConfirmBusy.set(false);
        this.closeStatusConfirm();
        this.notifications.success(`تم تحديث حالة الطلب #${order.orderNumber} إلى ${this.statusArabic(newStatus)}.`);
        this.loadOrders();
      },
      error: (err: any) => {
        this.statusConfirmBusy.set(false);
        const code = err?.error?.error?.code;
        if (err?.status === 409 || code === 'CONFLICT' || code === 'INVALID_STATUS_TRANSITION') {
          this.closeStatusConfirm();
          // The order moved since it was rendered - reload to show the true state.
          this.notifications.warning('تم تغيير حالة الطلب بواسطة عملية أخرى، جاري تحديث القائمة.');
          this.loadOrders();
        }
        // All other failures are surfaced by the global error interceptor.
      },
    });
  }

  openShippingModal(order: OrderAdminItem): void {
    this.shippingModalOrder.set(order);
    this.carrier.set(order.carrier || 'أرامكس');
    this.trackingNumber.set(order.trackingNumber || '');
  }

  closeShippingModal(): void {
    this.shippingModalOrder.set(null);
  }

  saveShipping(): void {
    const order = this.shippingModalOrder();
    if (!order) return;

    this.isSavingShipping.set(true);
    this.orderAdminService
      .updateShipping(order.id, {
        carrier: this.carrier(),
        trackingNumber: this.trackingNumber(),
      })
      .subscribe({
        next: () => {
          this.isSavingShipping.set(false);
          this.closeShippingModal();
          this.notifications.success(`تم تحديث بيانات شحن الطلب #${order.orderNumber} بنجاح.`);
          this.loadOrders();
        },
        error: () => {
          this.isSavingShipping.set(false);
          // Global error interceptor toasts the failure.
        },
      });
  }

  viewDetails(order: OrderAdminItem): void {
    this.selectedOrder.set(order);
  }

  closeDetails(): void {
    this.selectedOrder.set(null);
  }

  statusArabic(status: string): string {
    return orderStatusLabel(status);
  }

  paymentStatusArabic(status: string): string {
    return paymentStatusLabel(status);
  }
}
