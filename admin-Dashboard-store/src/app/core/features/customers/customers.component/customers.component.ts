import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { ActivatedRoute } from '@angular/router';
import { environment } from '../../../../../environments/environment';
import { searchTermFromUrl } from '../../../shared/utils/deep-link';
import { queryParams } from '../../../shared/utils/query-params';

/** Rows per request. The API caps `limit` at 100; 50 is one screen of scrolling. */
const PAGE_LIMIT = 50;

/** `ListCustomersQueryDto` rejects a longer `q` with a 400, so the page never sends one. */
const QUERY_MAX_LENGTH = 120;

export interface CustomerAdminRow {
  id: string;
  name?: string | null;
  email: string;
  phone?: string | null;
  status: string;
  createdAt: string;
  ordersCount?: number;
  totalSpentCents?: number;
}

@Component({
  selector: 'app-customers',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './customers.component.html',
  styleUrl: './customers.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CustomersComponent implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);

  readonly customers = signal<CustomerAdminRow[]>([]);
  readonly loading = signal<boolean>(false);
  /** Accounts in the database that match the current term, from `meta.total`. */
  readonly total = signal<number>(0);
  /** Why the table is empty when the reason is an outage and not a quiet shop. */
  readonly error = signal<string | null>(null);
  readonly searchTerm = signal<string>('');

  ngOnInit(): void {
    // The first value of the stream is the `?q=` this page was opened with, so
    // the customer chosen in the header search is filtered by the very first
    // request instead of being lost behind an unfiltered list.
    searchTermFromUrl(this.route, this.destroyRef).subscribe((term) => {
      this.searchTerm.set(term);
      this.fetchCustomers();
    });
  }

  /** The search box asks the database; nothing is filtered in the browser. */
  applySearch(term: string): void {
    this.searchTerm.set(term);
    this.fetchCustomers();
  }

  clearSearch(): void {
    this.applySearch('');
  }

  /** `UserStatus` has two values in the schema; a blocked account is not shown as active. */
  statusLabel(status: string): string {
    if (status === 'ACTIVE') return 'نشط';
    if (status === 'BLOCKED') return 'محظور';
    return status;
  }

  isBlocked(status: string): boolean {
    return status === 'BLOCKED';
  }

  fetchCustomers(): void {
    this.loading.set(true);
    this.error.set(null);

    const term = this.searchTerm().trim().slice(0, QUERY_MAX_LENGTH);
    const params = queryParams({ limit: PAGE_LIMIT, q: term });

    this.http
      .get<{ data: CustomerAdminRow[]; meta?: { total?: number } }>(
        `${environment.apiUrl}/admin/customers`,
        { params },
      )
      .subscribe({
        next: (res) => {
          const list = Array.isArray(res?.data) ? res.data : [];
          this.customers.set(list);
          // `meta.total` is the server's count; the rows on screen are one page of it.
          this.total.set(res?.meta?.total ?? list.length);
          this.loading.set(false);
        },
        error: (err) => {
          // The failure replaces the rows: an old page under a new error reads
          // like a live list, which is what this page used to do silently.
          this.customers.set([]);
          this.total.set(0);
          this.error.set(err?.error?.error?.message || 'تعذّر تحميل قائمة العملاء من الخادم.');
          this.loading.set(false);
        },
      });
  }
}
