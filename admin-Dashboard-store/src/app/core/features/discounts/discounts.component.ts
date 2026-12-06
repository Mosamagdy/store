import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  CouponItem,
  DiscountCampaign,
  PromotionsAdminService,
} from '../../services/promotions-admin.service';
import { NotificationService } from '../../services/notification.service';
import { egpToCents } from '../../shared/utils/egp-cents';

@Component({
  selector: 'app-discounts',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './discounts.component.html',
  styleUrl: './discounts.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DiscountsComponent implements OnInit {
  private readonly promoService = inject(PromotionsAdminService);
  private readonly notifications = inject(NotificationService);

  readonly activeTab = signal<'discounts' | 'coupons' | 'offers'>('coupons');

  readonly discounts = this.promoService.discounts;
  readonly coupons = this.promoService.coupons;
  readonly offers = this.promoService.offers;
  readonly loading = this.promoService.loading;
  /** Why the open tab is empty: the server refused, or the store really has none. */
  readonly error = this.promoService.error;

  // Coupon Create Form Dialog
  readonly isCouponDialogOpen = signal(false);
  readonly couponCode = signal('');
  readonly couponType = signal<'PERCENT' | 'FIXED'>('PERCENT');
  readonly couponValue = signal<number>(10);
  readonly couponMinSubtotal = signal<number>(200);
  readonly couponMaxDiscount = signal<number | null>(100);
  readonly couponUsageLimit = signal<number | null>(50);
  readonly isCreatingCoupon = signal(false);

  // Discount Create Form Dialog
  readonly isDiscountDialogOpen = signal(false);
  readonly discountName = signal('');
  readonly discountType = signal<'PERCENT' | 'FIXED'>('PERCENT');
  readonly discountValue = signal<number>(15);
  readonly discountStartsAt = signal(new Date().toISOString().slice(0, 10));
  readonly discountEndsAt = signal(new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10));
  readonly isCreatingDiscount = signal(false);

  // Action feedback reaches the admin as a toast from NotificationService; the
  // tables themselves answer for the data that is really in the database.

  ngOnInit(): void {
    this.refreshCurrentTab();
  }

  setTab(tab: 'discounts' | 'coupons' | 'offers'): void {
    this.activeTab.set(tab);
    this.refreshCurrentTab();
  }

  refreshCurrentTab(): void {
    const tab = this.activeTab();
    // The store records the failure for the banner and the global interceptor
    // toasts it; a handler here only keeps the error out of the subscription.
    if (tab === 'coupons') {
      this.promoService.fetchCoupons().subscribe({ error: () => {} });
    } else if (tab === 'discounts') {
      this.promoService.fetchDiscounts().subscribe({ error: () => {} });
    } else {
      this.promoService.fetchOffers().subscribe({ error: () => {} });
    }
  }

  /** Reads the open tab again after a failed read. */
  retry(): void {
    this.refreshCurrentTab();
  }

  // === COUPON ACTIONS ===
  openCouponDialog(): void {
    this.couponCode.set('');
    this.couponType.set('PERCENT');
    this.couponValue.set(10);
    this.couponMinSubtotal.set(200);
    this.couponMaxDiscount.set(100);
    this.couponUsageLimit.set(50);
    this.isCouponDialogOpen.set(true);
  }

  closeCouponDialog(): void {
    this.isCouponDialogOpen.set(false);
  }

  saveCoupon(): void {
    if (!this.couponCode().trim()) {
      this.notifications.warning('يرجى إدخال كود الكوبون.');
      return;
    }

    this.isCreatingCoupon.set(true);
    this.promoService
      .createCoupon({
        code: this.couponCode().trim().toUpperCase(),
        type: this.couponType(),
        value: this.couponValue(),
        minSubtotalCents: this.couponMinSubtotal()
          ? egpToCents(this.couponMinSubtotal()!)
          : undefined,
        maxDiscountCents: this.couponMaxDiscount()
          ? egpToCents(this.couponMaxDiscount()!)
          : undefined,
        usageLimit: this.couponUsageLimit() ?? undefined,
        startsAt: new Date().toISOString(),
        isActive: true,
      })
      .subscribe({
        next: () => {
          this.isCreatingCoupon.set(false);
          this.closeCouponDialog();
          this.notify('تم إنشاء قسيمة الخصم بنجاح.');
          this.refreshCurrentTab();
        },
        error: () => {
          this.isCreatingCoupon.set(false);
          // Global error interceptor toasts the failure.
        },
      });
  }

  toggleCouponActive(coupon: CouponItem): void {
    this.promoService.updateCoupon(coupon.id, { isActive: !coupon.isActive }).subscribe({
      next: () => {
        this.notify(`تم ${!coupon.isActive ? 'تفعيل' : 'تعطيل'} الكوبون ${coupon.code}.`);
        this.refreshCurrentTab();
      },
      // A rejected write is toasted by the global interceptor; the list simply
      // stays as the database has it.
      error: () => {},
    });
  }

  deleteCoupon(coupon: CouponItem): void {
    if (!confirm(`هل أنت متأكد من حذف الكوبون ${coupon.code}؟`)) return;

    this.promoService.deleteCoupon(coupon.id).subscribe({
      next: () => {
        this.notify(`تم حذف الكوبون ${coupon.code}.`);
        this.refreshCurrentTab();
      },
      error: () => {}, // Global error interceptor toasts the failure.
    });
  }

  // === DISCOUNT ACTIONS ===
  openDiscountDialog(): void {
    this.discountName.set('');
    this.discountType.set('PERCENT');
    this.discountValue.set(15);
    this.isDiscountDialogOpen.set(true);
  }

  closeDiscountDialog(): void {
    this.isDiscountDialogOpen.set(false);
  }

  saveDiscount(): void {
    if (!this.discountName().trim()) {
      this.notifications.warning('يرجى إدخال اسم الحملة الترويجية.');
      return;
    }

    this.isCreatingDiscount.set(true);
    this.promoService
      .createDiscount({
        name: this.discountName().trim(),
        type: this.discountType(),
        value: this.discountValue(),
        startsAt: new Date(this.discountStartsAt()).toISOString(),
        endsAt: new Date(this.discountEndsAt()).toISOString(),
        isActive: true,
      })
      .subscribe({
        next: () => {
          this.isCreatingDiscount.set(false);
          this.closeDiscountDialog();
          this.notify('تم إنشاء حملة التخفيضات بنجاح.');
          this.refreshCurrentTab();
        },
        error: () => {
          this.isCreatingDiscount.set(false);
          // Global error interceptor toasts the failure.
        },
      });
  }

  deleteDiscount(discount: DiscountCampaign): void {
    if (!confirm(`هل تريد حذف حملة "${discount.name}"؟`)) return;

    this.promoService.deleteDiscount(discount.id).subscribe({
      next: () => {
        this.notify('تم حذف الحملة بنجاح.');
        this.refreshCurrentTab();
      },
      error: () => {}, // Global error interceptor toasts the failure.
    });
  }

  private notify(msg: string): void {
    this.notifications.success(msg);
  }
}
