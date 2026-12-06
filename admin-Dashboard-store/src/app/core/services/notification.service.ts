import { Injectable, signal, computed } from '@angular/core';

export type ToastKind = 'success' | 'error' | 'warning' | 'info';

export interface Toast {
  id: number;
  kind: ToastKind;
  message: string;
}

/**
 * Centralized toast/notification store. Components push user feedback here
 * instead of using native alert(); a global host renders the queue.
 */
@Injectable({ providedIn: 'root' })
export class NotificationService {
  private letId = 0;
  private readonly _toasts = signal<Toast[]>([]);

  readonly toasts = this._toasts.asReadonly();
  readonly hasToasts = computed(() => this._toasts().length > 0);

  push(kind: ToastKind, message: string, durationMs = 4500): number {
    const id = ++this.letId;
    this._toasts.update((list) => [...list, { id, kind, message }]);
    if (durationMs > 0) {
      setTimeout(() => this.dismiss(id), durationMs);
    }
    return id;
  }

  success(message: string, durationMs?: number): number {
    return this.push('success', message, durationMs);
  }

  error(message: string, durationMs?: number): number {
    return this.push('error', message, durationMs ?? 6000);
  }

  warning(message: string, durationMs?: number): number {
    return this.push('warning', message, durationMs);
  }

  info(message: string, durationMs?: number): number {
    return this.push('info', message, durationMs);
  }

  dismiss(id: number): void {
    this._toasts.update((list) => list.filter((t) => t.id !== id));
  }
}
