import { ChangeDetectionStrategy, Component, OnInit, computed, inject } from '@angular/core';
import {
  DashboardPeriod,
  DashboardService,
} from '../data-access/dashboard.service';
import { WelcomeBannerComponent } from '../ui/welcome-banner.component/welcome-banner.component';
import { StatsOverviewComponent } from '../ui/stats-overview.component/stats-overview.component';
import { SalesChartComponent } from '../ui/sales-chart.component/sales-chart.component';
import { OrderHeatmapComponent } from '../ui/order-heatmap.component/order-heatmap.component';
import { OrderStatusWidgetComponent } from '../ui/order-status-widget.component/order-status-widget.component';
import { QuickActionsComponent } from '../ui/quick-actions.component/quick-actions.component';
import { StockAlertsSummaryComponent } from '../ui/stock-alerts-summary.component/stock-alerts-summary.component';
import { RecentInventoryTableComponent } from '../ui/recent-inventory-table.component/recent-inventory-table.component';
import { TopProductsComponent } from '../ui/top-products.component/top-products.component';
import { QuickNavigationComponent } from '../ui/quick-navigation.component/quick-navigation.component';

/** The windows `DashboardQueryDto` accepts; anything else is a 400. */
const PERIODS: readonly DashboardPeriod[] = [7, 30, 90];

/**
 * The operations overview: one store, one batch request per window, every panel
 * a view over the numbers the API produced.
 *
 * It used to inject two services that both fetched `GET /admin/dashboard` for the
 * same page, and to render a reviews panel and a "lot control" panel that no
 * endpoint could supply. Both panels are gone (§3 of the audit: no source → no
 * card); the heatmap replaces the bar of divs that stood where real analytics are.
 */
@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [
    WelcomeBannerComponent,
    StatsOverviewComponent,
    SalesChartComponent,
    OrderHeatmapComponent,
    OrderStatusWidgetComponent,
    QuickActionsComponent,
    StockAlertsSummaryComponent,
    RecentInventoryTableComponent,
    TopProductsComponent,
    QuickNavigationComponent,
  ],
  templateUrl: './dashboard.component.html',
  styleUrl: './dashboard.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DashboardComponent implements OnInit {
  /** Private on purpose: the template reads the flat signals below, not the store. */
  private readonly svc = inject(DashboardService);

  readonly periods = PERIODS;

  /** Exposed as flat signals so the template never reaches into a service. */
  readonly stats = this.svc.stats;
  readonly trend = this.svc.trend;
  readonly movements = this.svc.movements;
  readonly loading = this.svc.loading;
  readonly error = this.svc.error;
  readonly period = this.svc.period;
  readonly generatedAt = this.svc.generatedAt;
  readonly totalOrders = this.svc.totalOrders;
  readonly pendingOrders = this.svc.pendingOrders;

  /** The widget lists statuses, so it gets the buckets and not a pre-filtered view. */
  readonly orderCounts = computed(() => this.stats()?.orderCounts ?? null);

  ngOnInit(): void {
    this.svc.loadDashboard().subscribe();
  }

  setPeriod(period: DashboardPeriod): void {
    if (period === this.period()) return;
    this.svc.setPeriod(period).subscribe();
  }

  reload(): void {
    this.svc.loadDashboard().subscribe();
  }
}
