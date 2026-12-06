import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { environment } from '../../../../environments/environment';
import { NotificationService } from '../../services/notification.service';
import { AdminInboxService } from './admin-inbox.service';
import { AuthService } from '../../services/auth.service';
import { ProductService } from '../../features/products/data-access/product.service';
import { productIdFromPayload } from './admin-stream-payload';

const POLL_MS = 30_000;

export type StreamMode = 'live' | 'poll' | 'off';

/** Shared contract with backend DomainEvent payloads (QA-0035). */
export interface AdminStreamEvent {
  type: string;
  payload?: Record<string, unknown>;
  id?: string;
  at?: string;
}

/**
 * Signals-based admin realtime feed. Tries ticketed SSE; falls back to 30s polling
 * when `/admin/stream` is not deployed yet.
 */
@Injectable({ providedIn: 'root' })
export class AdminStreamService {
  private readonly http = inject(HttpClient);
  private readonly notifications = inject(NotificationService);
  private readonly inbox = inject(AdminInboxService);
  private readonly products = inject(ProductService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);

  readonly mode = signal<StreamMode>('off');
  readonly lastEventAt = signal<number | null>(null);

  private eventSource: EventSource | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private seenOrderCount: number | null = null;
  private destroyHookRegistered = false;
  /** Guards the gap between ticket mint and EventSource onopen (QA-0039). */
  private connecting = false;

  connect(): void {
    if (!this.auth.isStaffOrAdmin()) return;
    if (this.mode() !== 'off' || this.connecting) return;
    this.connecting = true;
    this.ensureDestroyHook();
    this.trySse();
  }

  disconnect(): void {
    this.connecting = false;
    this.eventSource?.close();
    this.eventSource = null;
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    this.mode.set('off');
  }

  /** True when an EventSource is open (used by logout/reconnect tests). */
  hasOpenEventSource(): boolean {
    return this.eventSource !== null;
  }

  private ensureDestroyHook(): void {
    if (this.destroyHookRegistered) return;
    this.destroyHookRegistered = true;
    this.destroyRef.onDestroy(() => this.disconnect());
  }

  private trySse(): void {
    const ticketUrl = `${environment.apiUrl}/admin/stream/ticket`;
    this.http
      .post<{ data?: { ticket?: string } }>(
        ticketUrl,
        {},
        { withCredentials: environment.refreshCookieEnabled },
      )
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          const ticket = res?.data?.ticket;
          if (!ticket) {
            this.connecting = false;
            this.startPolling('poll');
            return;
          }
          const streamUrl = `${environment.apiUrl}/admin/stream?ticket=${encodeURIComponent(ticket)}`;
          const es = new EventSource(streamUrl);
          this.eventSource = es;
          this.connecting = false;
          this.mode.set('live');
          const types = [
            'product.updated',
            'product.removed',
            'order.created',
            'order.status_changed',
            'stock.low',
            'stock.changed',
            'payment.paid',
            'payment.refund_required',
            'catalog.version',
          ] as const;
          for (const type of types) {
            es.addEventListener(type, (ev) => {
              let payload: Record<string, unknown> = {};
              try {
                payload = JSON.parse((ev as MessageEvent).data) as Record<string, unknown>;
              } catch {
                /* ignore */
              }
              this.handleMessage(JSON.stringify({ type, payload }));
            });
          }
          es.onerror = () => {
            es.close();
            this.eventSource = null;
            this.startPolling('poll');
          };
        },
        error: () => {
          this.connecting = false;
          this.startPolling('poll');
        },
      });
  }

  private startPolling(reason: StreamMode): void {
    this.connecting = false;
    this.mode.set(reason);
    this.pollOnce();
    if (!this.pollTimer) {
      this.pollTimer = setInterval(() => this.pollOnce(), POLL_MS);
    }
  }

  private pollOnce(): void {
    this.inbox
      .refreshUnreadCount()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (count) => {
          if (count !== null) {
            if (this.seenOrderCount !== null && count > this.seenOrderCount) {
              this.notifications.info('إشعارات جديدة في صندوق الوارد.');
            }
            this.seenOrderCount = count;
          }
          this.lastEventAt.set(Date.now());
        },
      });
  }

  private handleMessage(raw: string): void {
    this.lastEventAt.set(Date.now());
    let event: AdminStreamEvent | null = null;
    try {
      event = JSON.parse(raw) as AdminStreamEvent;
    } catch {
      return;
    }
    if (!event?.type) return;
    switch (event.type) {
      case 'product.removed': {
        const id = productIdFromPayload(event.payload);
        if (id) this.products.removeProductFromList(id);
        break;
      }
      case 'product.updated':
        this.lastEventAt.set(Date.now());
        break;
      case 'order.created':
        this.notifications.info('طلب جديد وصل إلى المتجر.');
        break;
      case 'order.status_changed':
        this.notifications.info('تم تحديث حالة طلب.');
        break;
      case 'payment.refund_required':
        this.notifications.warning('دفعة تحتاج مراجعة / استرداد يدوي.');
        break;
      case 'stock.low':
        this.notifications.warning('تنبيه: مخزون منخفض.');
        break;
      default:
        break;
    }
  }
}
