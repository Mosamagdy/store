import { Injectable, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../environments/environment';

export type BackendStatus = 'checking' | 'up' | 'down';

/** Nest `@nestjs/terminus` reply; only the fields the UI is allowed to claim. */
// interface HealthReport {
//   status: 'ok' | 'error';
//   info?: Record<string, { status?: string }>;
//   error?: Record<string, unknown>;
// }
interface HealthReport {
  status: 'ok' | 'error';
  info?: Record<string, { status?: string; responseTime?: number }>;
  details?: Record<string, { status?: string; responseTime?: number }>;
  error?: Record<string, unknown>;
}

interface ApiResponse<T> {
  data: T;
  meta: unknown | null;
}
const STATUS_LABEL_AR: Record<BackendStatus, string> = {
  checking: 'جارٍ التحقق من الاتصال…',
  up: 'متصل — قاعدة البيانات تستجيب',
  down: 'غير متصل — تعذّر الوصول إلى الخادم',
};

/**
 * One honest question about the server: `GET /health/ready`, which pings the
 * database through Prisma.
 *
 * The sidebar used to print "متصل 100%" and "خوادم مشفرة SSL · امتثال صيدلي"
 * without asking anything. Nothing here polls: the check runs when the layout is
 * opened and again when the admin presses it, so the words on screen always
 * describe a request that actually happened.
 */
@Injectable({ providedIn: 'root' })
export class HealthService {
  private readonly http = inject(HttpClient);

  readonly status = signal<BackendStatus>('checking');
  /** When the last answer arrived, so "connected" is a dated claim. */
  readonly checkedAt = signal<string | null>(null);
  readonly statusLabel = signal<string>(STATUS_LABEL_AR['checking']);

  check(): void {
    this.status.set('checking');
    this.statusLabel.set(STATUS_LABEL_AR['checking']);

    this.http.get<ApiResponse<HealthReport>>(`${environment.apiUrl}/health/ready`).subscribe({
      next: (response) => {
        const report = response.data;

        const databaseUp = report?.info?.['database']?.status === 'up';

        this.apply(report?.status === 'ok' && databaseUp ? 'up' : 'down');

      },
      error: () => this.apply('down'),
    });
  }

  private apply(next: BackendStatus): void {
    this.status.set(next);
    this.statusLabel.set(STATUS_LABEL_AR[next]);
    this.checkedAt.set(new Date().toISOString());
  }
}
