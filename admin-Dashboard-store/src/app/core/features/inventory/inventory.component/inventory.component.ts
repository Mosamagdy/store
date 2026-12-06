import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { InventoryService } from '../data-access/inventory.service';
import { NotificationService } from '../../../services/notification.service';
import { InventoryStatsComponent } from '../ui/inventory-stats.component/inventory-stats.component';
import { OversellingGuardComponent } from '../ui/overselling-guard.component/overselling-guard.component';
import { InventoryFiltersComponent } from '../ui/inventory-filters.component/inventory-filters.component';
import { InventoryTableComponent } from '../ui/inventory-table.component/inventory-table.component';
import { AuditTrailComponent } from '../ui/audit-trail.component/audit-trail.component';
import { StockMovementDialogComponent } from '../ui/stock-movement-dialog.component/stock-movement-dialog.component';
import { ProductInterface } from '../../../models/interfaces/product.interface';
import { MovementKind, StockMovementDto } from '../../../models/interfaces/inventory.interface';

@Component({
  selector: 'app-inventory',
  standalone: true,
  imports: [
    InventoryStatsComponent,
    OversellingGuardComponent,
    InventoryFiltersComponent,
    InventoryTableComponent,
    AuditTrailComponent,
    StockMovementDialogComponent,
  ],
  templateUrl: './inventory.component.html',
  styleUrl: './inventory.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class InventoryComponent implements OnInit {
  private readonly inventoryService = inject(InventoryService);
  private readonly notifications = inject(NotificationService);

  readonly isDialogOpen = signal<boolean>(false);
  readonly selectedProductForMovement = signal<ProductInterface | null>(null);
  readonly dialogMovementKind = signal<MovementKind>('receive');
  /** The ledger drawer is opened on demand, so its query is not paid for on load. */
  readonly isLedgerOpen = signal<boolean>(false);

  ngOnInit(): void {
    // One fetch per concern, all of them independent: rows (paginated server-side),
    // catalogue-wide KPIs, and the category facet. The page used to fire the rows
    // request twice (once here, once through a second service).
    this.inventoryService.loadInventory().subscribe();
    this.inventoryService.loadSummary().subscribe();
    this.inventoryService.loadCategories().subscribe();
  }

  // Service signals
  readonly summary = this.inventoryService.summary;
  readonly summaryLoading = this.inventoryService.summaryLoading;
  readonly filters = this.inventoryService.filters;
  readonly categories = this.inventoryService.categories;
  readonly products = this.inventoryService.rows;
  readonly totalItems = this.inventoryService.totalItems;
  readonly currentPage = this.inventoryService.page;
  readonly totalPages = this.inventoryService.totalPages;
  readonly pageSize = this.inventoryService.pageSize;
  readonly sortBy = this.inventoryService.sortBy;
  readonly order = this.inventoryService.order;
  readonly loading = this.inventoryService.loading;
  readonly error = this.inventoryService.error;
  readonly selectedIds = this.inventoryService.selectedIds;
  readonly isAllSelected = this.inventoryService.isAllSelected;
  readonly ledger = this.inventoryService.ledger;
  readonly ledgerLoading = this.inventoryService.ledgerLoading;

  // Filter handlers
  onSearch(search: string): void {
    this.inventoryService.setSearch(search);
  }

  onCategory(category: string): void {
    this.inventoryService.setCategory(category);
  }

  onState(state: string): void {
    this.inventoryService.setState(state);
  }

  onSort(sortBy: string): void {
    this.inventoryService.setSort(sortBy as 'availableStock' | 'totalStock' | 'sku' | 'nameEn');
  }

  onToggleOrder(): void {
    this.inventoryService.toggleOrder();
  }

  onResetFilters(): void {
    this.inventoryService.resetFilters();
  }

  // Pagination & selection
  onPageChanged(page: number): void {
    this.inventoryService.setPage(page);
  }

  onPageSizeChanged(size: number): void {
    this.inventoryService.setPageSize(size);
  }

  onToggleSelectAll(): void {
    this.inventoryService.toggleSelectAll();
  }

  onToggleSelectItem(id: string): void {
    this.inventoryService.toggleSelectItem(id);
  }

  // Stock ledger drawer
  toggleLedger(): void {
    const next = !this.isLedgerOpen();
    this.isLedgerOpen.set(next);
    if (next && this.ledger().length === 0) {
      this.inventoryService.loadLedger().subscribe();
    }
  }

  onViewProductLedger(product: ProductInterface): void {
    this.isLedgerOpen.set(true);
    this.inventoryService.loadProductMovements(product.id).subscribe();
  }

  // Stock movement dialog
  openMovementDialog(data?: { product: ProductInterface; kind: MovementKind }): void {
    if (data) {
      this.selectedProductForMovement.set(data.product);
      this.dialogMovementKind.set(data.kind);
    } else {
      const first = this.products()[0] ?? null;
      this.selectedProductForMovement.set(first);
      this.dialogMovementKind.set('receive');
    }
    this.isDialogOpen.set(true);
  }

  closeMovementDialog(): void {
    this.isDialogOpen.set(false);
    this.selectedProductForMovement.set(null);
  }

  onSubmitMovement(dto: StockMovementDto): void {
    this.inventoryService.adjustStock(dto).subscribe((result) => {
      if (result.ok) {
        this.closeMovementDialog();
        this.notifications.success('سُجّلت الحركة في دفتر المخزون.');
      } else {
        // The server is the authority on whether a movement is allowed, so the
        // rejection reason shown here is its own message, not a local guess.
        this.notifications.warning(result.reason);
      }
    });
  }

  // Export CSV
  exportCsv(): void {
    const csvContent = this.inventoryService.exportCsv();
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `inventory-ledger-${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }
}
