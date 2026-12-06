import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { AuthService } from '../../services/auth.service';
import { HealthService } from '../../services/health.service';

interface NavItem {
  label: string;
  route: string;
  icon: string;
}

/**
 * Operations navigation.
 *
 * Every entry is a route `app.routes.ts` actually resolves: the "إدارة المحتوى
 * والصفحات" item pointed at `/content`, which no module implements, so the
 * wildcard sent the admin to the inventory page and the click looked like a bug
 * in the new page. It is gone rather than being wired to an empty screen, and no
 * entry carries a counter — a number that does not come from the API is a lie
 * with a badge around it (§4).
 */
@Component({
  selector: 'app-sidebar',
  standalone: true,
  imports: [RouterLink, RouterLinkActive, DatePipe],
  templateUrl: './sidebar.component.html',
  styleUrl: './sidebar.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SidebarComponent implements OnInit {
  private authService = inject(AuthService);
  private health = inject(HealthService);

  readonly navItems: NavItem[] = [
    { label: 'لوحة التحكم المركزية', route: '/dashboard', icon: 'dashboard' },
    { label: 'إدارة الطلبات والشحن', route: '/orders', icon: 'orders' },
    { label: 'المستحضرات والكتالوج', route: '/products', icon: 'catalog' },
    { label: 'المخزون وسجل حركة الأصناف', route: '/inventory', icon: 'inventory' },
    { label: 'إدارة العملاء والمرضى', route: '/customers', icon: 'customers' },
    { label: 'العروض وقسائم الخصم', route: '/discounts', icon: 'discounts' },
    { label: 'التقارير المالية والتحليلات', route: '/reports', icon: 'reports' },
    { label: 'إعدادات النظام والتراخيص', route: '/settings', icon: 'settings' },
  ];

  readonly status = this.health.status;
  readonly statusLabel = this.health.statusLabel;
  readonly checkedAt = this.health.checkedAt;

  ngOnInit(): void {
    this.health.check();
  }

  recheck(): void {
    this.health.check();
  }

  onLogout(): void {
    this.authService.logout().subscribe();
  }
}
