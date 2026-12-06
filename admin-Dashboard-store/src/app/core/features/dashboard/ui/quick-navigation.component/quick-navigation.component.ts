import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';

export interface QuickNavItem {
  label: string;
  route: string;
  description: string;
}

@Component({
  selector: 'app-quick-navigation',
  standalone: true,
  imports: [RouterLink],
  templateUrl: './quick-navigation.component.html',
  styleUrl: './quick-navigation.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class QuickNavigationComponent {
  /**
   * Static navigation config, not data: every route below is declared in
   * `app.routes.ts`, and the wording only claims what that page can do. It used to
   * advertise "الدفعات" (batches) on the inventory tile, which this schema has no
   * table for, and to bind `href`, which reloaded the whole application instead of
   * walking the router. The `icon` field was carried, never rendered, and is gone.
   */
  readonly navItems: QuickNavItem[] = [
    { label: 'الطلبات', route: '/orders', description: 'مراجعة الطلبات وتحديث حالتها' },
    { label: 'المخزون', route: '/inventory', description: 'الأرصدة ودفق حركة المستودع' },
    { label: 'المستحضرات', route: '/products', description: 'الكتالوج والنشر والتسعير' },
    { label: 'العملاء', route: '/customers', description: 'حسابات العملاء وسجلهم' },
    { label: 'التقارير', route: '/reports', description: 'التقارير المالية والتصدير' },
    { label: 'الإعدادات', route: '/settings', description: 'إعدادات المتجر والنظام' },
  ];
}
