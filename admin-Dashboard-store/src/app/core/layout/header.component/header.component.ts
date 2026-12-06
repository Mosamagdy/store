import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  HostListener,
  OnInit,
  viewChild,
  computed,
  inject,
  signal,
} from '@angular/core';
import { DatePipe } from '@angular/common';
import { NavigationEnd, Router } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { filter } from 'rxjs';
import { AdminStreamService } from '../data-access/admin-stream.service';
import { AuthService } from '../../services/auth.service';
import { NotificationService } from '../../services/notification.service';
import { AdminInboxService, InboxStateFilter } from '../data-access/admin-inbox.service';
import { GlobalSearchService } from '../data-access/global-search.service';
import { AdminNotificationRow } from '../../models/interfaces/admin-notification.interface';
import { SearchHit } from '../../models/interfaces/search.interface';
import { ClickOutsideDirective } from '../../shared/directives/click-outside.directive';
import { relativeTimeAr } from '../../shared/utils/relative-time';

/**
 * First URL segment → the words the breadcrumb is allowed to use.
 *
 * The sub-bar used to print "المخزون والمستودع المعملي ◀ المستودع الرئيسي: سلسلة
 * التبريد 4°C" on every page, whatever the admin was looking at, and named a
 * cold-chain warehouse that no endpoint reports. Now each crumb comes from the
 * URL the router actually landed on.
 */
const CRUMB_LABELS: Record<string, string> = {
  dashboard: 'لوحة التحكم المركزية',
  inventory: 'المخزون وسجل الحركة',
  products: 'المستحضرات والكتالوج',
  orders: 'الطلبات والشحن',
  customers: 'العملاء',
  discounts: 'العروض والخصومات',
  reports: 'التقارير',
  settings: 'إعدادات النظام',
};

const ENTITY_LABEL_AR: Record<SearchHit['type'], string> = {
  PRODUCT: 'منتج',
  CATEGORY: 'تصنيف',
  CUSTOMER: 'عميل',
  ORDER: 'طلب',
};

const SEVERITY_LABEL_AR: Record<AdminNotificationRow['severity'], string> = {
  INFO: 'معلومة',
  WARNING: 'تحذير',
  CRITICAL: 'حرج',
};

/** A server row plus the age label rendered beside it. */
type InboxRow = AdminNotificationRow & { age: string | null };

@Component({
  selector: 'app-header',
  standalone: true,
  imports: [DatePipe, ClickOutsideDirective],
  templateUrl: './header.component.html',
  styleUrl: './header.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HeaderComponent implements OnInit {
  protected readonly authService = inject(AuthService);
  private readonly notifications = inject(NotificationService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly searchInput = viewChild<ElementRef<HTMLInputElement>>('searchInput');

  protected readonly inbox = inject(AdminInboxService);
  protected readonly search = inject(GlobalSearchService);
  protected readonly stream = inject(AdminStreamService);

  /** Advanced on every poll so relative labels age without their own timer. */
  private readonly now = signal<number>(Date.now());

  readonly isBellOpen = signal<boolean>(false);
  readonly isScanning = signal<boolean>(false);
  /** -1 means nothing is highlighted yet, so Enter runs the search instead. */
  readonly activeHit = signal<number>(-1);

  readonly crumbs = signal<string[]>([]);

  /** `null` here means "the server has not answered yet", never zero. */
  readonly badgeText = computed(() => {
    const count = this.inbox.unreadCount();
    if (count === null) return '';
    return count > 99 ? '99+' : String(count);
  });

  readonly badgeAria = computed(() => {
    const count = this.inbox.unreadCount();
    if (count === null) return 'الإشعارات: تعذّر قراءة عدد غير المقروء';
    if (count === 0) return 'الإشعارات: لا جديد غير مقروء';
    return `الإشعارات: ${count} غير مقروء`;
  });

  /** Rows plus the age string the bell renders, recomputed when `now` moves. */
  readonly inboxRows = computed(() =>
    this.inbox.rows().map((row) => ({
      ...row,
      age: relativeTimeAr(row.createdAt, this.now()) ?? null,
    })),
  );

  readonly lastCountAge = computed(() => relativeTimeAr(this.inbox.lastCountAt(), this.now()));

  constructor() {
    this.router.events
      .pipe(
        filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((event) => this.buildCrumbs(event.urlAfterRedirects));
  }

  ngOnInit(): void {
    this.buildCrumbs(this.router.url);
    this.inbox.refreshUnreadCount().subscribe();
  }

  // ── Bell ────────────────────────────────────────────────────────────────
  toggleBell(): void {
    const next = !this.isBellOpen();
    this.isBellOpen.set(next);
    this.search.close();
    if (next) this.inbox.loadInbox().subscribe();
  }

  closeBell(): void {
    this.isBellOpen.set(false);
  }

  setFilter(next: InboxStateFilter): void {
    this.inbox.setFilter(next).subscribe();
  }

  /**
   * A row click is a read-receipt and a navigation, in that order: the `PATCH`
   * goes first, and the route only changes once the server has recorded it.
   */
  openRow(row: InboxRow): void {
    this.inbox.markRead(row.id).subscribe((updated) => {
      // `markRead` answers `null` when the write failed, and the whole point of
      // writing first is lost if the header moves on anyway: the panel stays
      // open with its dot intact so the admin can press the row again. The
      // global error interceptor has already said why, so nothing is repeated.
      if (!updated) return;
      if (row.link) {
        this.closeBell();
        this.router.navigateByUrl(row.link);
      }
    });
  }

  markAllRead(): void {
    this.inbox.markAllRead().subscribe((updated) => {
      if (updated === null) return;
      this.notifications.success(
        updated > 0 ? `تم تحديد ${updated} إشعار كمقروء.` : 'لا توجد إشعارات غير مقروءة.',
      );
    });
  }

  /**
   * The header's only write button: it asks the server to re-read live stock and
   * file an alert for every SKU at or below its own threshold. It replaced a
   * "إجراء سريع" button that was wired to nothing.
   */
  scanLowStock(): void {
    if (this.isScanning()) return;
    this.isScanning.set(true);
    this.inbox.scanLowStock().subscribe((result) => {
      this.isScanning.set(false);
      if (!result) {
        this.notifications.error('تعذّر تنفيذ فحص المخزون المنخفض.');
        return;
      }
      this.notifications.info(
        result.candidates > 0
          ? `رُفعت ${result.dispatched} تنبيهة مخزون منخفض.`
          : 'لا أصناف عند أو تحت حدّهم الأدنى الآن.',
      );
      this.inbox.refreshUnreadCount().subscribe();
      if (this.isBellOpen()) this.inbox.loadInbox().subscribe();
    });
  }

  severityLabel(severity: AdminNotificationRow['severity']): string {
    return SEVERITY_LABEL_AR[severity] ?? severity;
  }

  // ── Search ──────────────────────────────────────────────────────────────
  onSearchTerm(value: string): void {
    this.activeHit.set(-1);
    this.search.search(value);
  }

  entityLabel(type: SearchHit['type']): string {
    return ENTITY_LABEL_AR[type] ?? type;
  }

  focusSearch(): void {
    this.searchInput()?.nativeElement.focus();
  }

  /** Ctrl/Cmd+K is printed on the pill, so it has to actually work. */
  @HostListener('document:keydown', ['$event'])
  onKeydown(event: KeyboardEvent): void {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      this.focusSearch();
      return;
    }

    if (event.key === 'Escape') {
      this.closeBell();
      this.search.close();
      return;
    }

    if (!this.search.open() || !this.search.hasHits()) return;
    const last = this.search.hits().length - 1;

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      this.activeHit.update((i) => (i < last ? i + 1 : 0));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      this.activeHit.update((i) => (i > 0 ? i - 1 : last));
    } else if (event.key === 'Enter') {
      const index = this.activeHit();
      if (index >= 0) {
        event.preventDefault();
        this.pick(this.search.hits()[index]);
      }
    }
  }

  pick(hit: SearchHit): void {
    this.search.select(hit);
    this.activeHit.set(-1);
  }

  clearSearch(): void {
    const input = this.searchInput();
    if (input) input.nativeElement.value = '';
    this.search.reset();
  }

  closePanels(): void {
    this.closeBell();
    this.search.close();
  }

  /** The two states that can fail each get one honest retry button. */
  retryInbox(): void {
    this.inbox.loadInbox().subscribe();
  }

  retryCount(): void {
    this.inbox.refreshUnreadCount().subscribe();
  }

  private buildCrumbs(url: string): void {
    const segments = url.split('?')[0].split('/').filter(Boolean);
    const labels = segments.map((s) => CRUMB_LABELS[s] ?? decodeURIComponent(s));
    this.crumbs.set(['لوحة التحكم', ...labels]);
  }
}
