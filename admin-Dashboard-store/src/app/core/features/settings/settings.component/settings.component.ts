import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { SettingsAdminService } from '../../../services/settings-admin.service';
import { NotificationService } from '../../../services/notification.service';
import {
  ShippingAdminService,
  ShippingZone,
} from '../../../services/shipping-admin.service';

@Component({
  selector: 'app-settings',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './settings.component.html',
  styleUrl: './settings.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SettingsComponent implements OnInit {
  private readonly settingsService = inject(SettingsAdminService);
  private readonly shippingService = inject(ShippingAdminService);
  private readonly notifications = inject(NotificationService);

  readonly activeTab = signal<'general' | 'shipping'>('general');

  // Settings state
  readonly isSavingSettings = signal(false);
  /** The form may only write what the server has just read out. */
  readonly settingsLoaded = signal(false);

  /**
   * The six keys `backend/src/modules/settings/settings.keys.ts` declares - and
   * nothing else. The form used to edit `store.nameAr`, `support.email`,
   * `support.phone` and `shipping.freeThresholdCents`; three of those do not
   * exist and the fourth is misnamed, so `PUT /admin/settings` threw them away
   * while the page reported a successful save, and the fields showed invented
   * defaults instead of the store's real values.
   */
  readonly storeName = signal('');
  readonly storeCurrency = signal('');
  readonly vatPercent = signal<number | null>(null);
  /** Shown in pounds; the database keeps it in cents. */
  readonly freeShippingThreshold = signal<number | null>(null);
  readonly orderExpiryMinutes = signal<number | null>(null);
  readonly maintenanceMode = signal(false);

  // Shipping zones state
  readonly zones = this.shippingService.zones;
  readonly loadingZones = this.shippingService.loading;
  /** Two different reads, so two different reasons for an empty screen. */
  readonly settingsError = this.settingsService.error;
  readonly zonesError = this.shippingService.error;

  // Shipping Zone Modal
  readonly isZoneModalOpen = signal(false);
  readonly zoneCode = signal('');
  readonly zoneNameAr = signal('');
  readonly zoneNameEn = signal('');
  readonly zoneCostEgp = signal<number>(50);
  readonly zoneFreeOverEgp = signal<number | null>(500);
  readonly zoneEtaMin = signal<number>(1);
  readonly zoneEtaMax = signal<number>(3);
  readonly zoneIsActive = signal(true);
  readonly isSavingZone = signal(false);

  /**
   * A blank field means the server had no value, not that the admin may press
   * save: writing an empty form would overwrite a configured store.
   */
  readonly canSaveGeneral = computed(
    () =>
      this.settingsLoaded() &&
      !this.settingsError() &&
      this.storeName().trim().length > 0 &&
      this.vatPercent() !== null &&
      this.freeShippingThreshold() !== null &&
      this.orderExpiryMinutes() !== null,
  );

  ngOnInit(): void {
    this.loadAll();
  }

  loadAll(): void {
    this.settingsService.fetchSettings().subscribe({
      next: (res) => {
        const s = (res?.data ?? {}) as Record<string, unknown>;
        this.storeName.set(this.textOf(s['store.name']));
        this.storeCurrency.set(this.textOf(s['store.currency']));
        this.vatPercent.set(this.numberOf(s['pricing.vatPercent']));
        const cents = this.numberOf(s['shipping.freeShippingThresholdCents']);
        this.freeShippingThreshold.set(cents === null ? null : cents / 100);
        this.orderExpiryMinutes.set(this.numberOf(s['orders.expiryMinutes']));
        this.maintenanceMode.set(s['store.maintenanceMode'] === true);
        this.settingsLoaded.set(true);
      },
      // The store keeps the message for the banner; the save stays locked until
      // a read succeeds, so nothing is written over values never seen.
      error: () => this.settingsLoaded.set(false),
    });

    this.shippingService.fetchZones().subscribe({ error: () => {} });
  }

  /** Reads both the settings document and the zones again. */
  retry(): void {
    this.loadAll();
  }

  private textOf(value: unknown): string {
    return typeof value === 'string' ? value : '';
  }

  private numberOf(value: unknown): number | null {
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
  }

  saveGeneralSettings(): void {
    if (!this.canSaveGeneral()) return;
    this.isSavingSettings.set(true);

    // Only keys the controller accepts are sent; an unknown one is dropped in
    // silence, so the page never invents one.
    const payload = {
      'store.name': this.storeName().trim(),
      'store.currency': this.storeCurrency().trim().toUpperCase(),
      'pricing.vatPercent': Number(this.vatPercent()),
      'shipping.freeShippingThresholdCents': Math.round(Number(this.freeShippingThreshold()) * 100),
      'orders.expiryMinutes': Number(this.orderExpiryMinutes()),
      'store.maintenanceMode': this.maintenanceMode(),
    };

    this.settingsService.updateSettings(payload).subscribe({
      next: () => {
        this.isSavingSettings.set(false);
        this.notify('تم حفظ إعدادات النظام بنجاح.');
      },
      error: () => {
        this.isSavingSettings.set(false);
        // Global error interceptor surfaces the backend message as a toast.
      },
    });
  }

  // === SHIPPING ZONE ACTIONS ===
  openAddZoneModal(): void {
    this.zoneCode.set('');
    this.zoneNameAr.set('');
    this.zoneNameEn.set('');
    this.zoneCostEgp.set(50);
    this.zoneFreeOverEgp.set(500);
    this.zoneEtaMin.set(1);
    this.zoneEtaMax.set(3);
    this.zoneIsActive.set(true);
    this.isZoneModalOpen.set(true);
  }

  openEditZoneModal(zone: ShippingZone): void {
    this.zoneCode.set(zone.code);
    this.zoneNameAr.set(zone.nameAr);
    this.zoneNameEn.set(zone.nameEn);
    this.zoneCostEgp.set(zone.shippingCostCents / 100);
    this.zoneFreeOverEgp.set(zone.freeOverCents ? zone.freeOverCents / 100 : null);
    this.zoneEtaMin.set(zone.etaMinDays);
    this.zoneEtaMax.set(zone.etaMaxDays);
    this.zoneIsActive.set(zone.isActive);
    this.isZoneModalOpen.set(true);
  }

  closeZoneModal(): void {
    this.isZoneModalOpen.set(false);
  }

  saveZone(): void {
    if (!this.zoneCode().trim() || !this.zoneNameAr().trim()) {
      this.notifications.warning('يرجى إدخال كود المحافظة والاسم بالعربية.');
      return;
    }

    this.isSavingZone.set(true);
    const payload: ShippingZone = {
      code: this.zoneCode().trim().toUpperCase(),
      nameAr: this.zoneNameAr().trim(),
      nameEn: this.zoneNameEn().trim() || this.zoneCode().trim(),
      shippingCostCents: Math.round(this.zoneCostEgp() * 100),
      freeOverCents: this.zoneFreeOverEgp() ? Math.round(this.zoneFreeOverEgp()! * 100) : null,
      etaMinDays: this.zoneEtaMin(),
      etaMaxDays: this.zoneEtaMax(),
      isActive: this.zoneIsActive(),
    };

    const shipping = this.shippingService;
    shipping.upsertZone(payload).subscribe({
      next: () => {
        this.isSavingZone.set(false);
        this.closeZoneModal();
        this.notify('تم حفظ نطاق الشحن بنجاح.');
        this.shippingService.fetchZones().subscribe({ error: () => {} });
      },
      error: () => {
        this.isSavingZone.set(false);
        // Global error interceptor toasts the failure.
      },
    });
  }

  deleteZone(zone: ShippingZone): void {
    if (!confirm(`هل أنت متأكد من حذف نطاق الشحن (${zone.nameAr})؟`)) return;

    const shipping = this.shippingService;
    shipping.deleteZone(zone.code).subscribe({
      next: () => {
        this.notify(`تم حذف نطاق ${zone.nameAr}.`);
        this.shippingService.fetchZones().subscribe({ error: () => {} });
      },
      error: () => {}, // Global error interceptor toasts the failure.
    });
  }

  private notify(msg: string): void {
    this.notifications.success(msg);
  }
}
