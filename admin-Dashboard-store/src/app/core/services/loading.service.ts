import { Injectable, computed, signal } from '@angular/core';

/**
 * Tracks in-flight HTTP requests so a global progress indicator can be shown.
 * Uses a counter (not a boolean) so overlapping requests don't clear it early.
 */
@Injectable({ providedIn: 'root' })
export class LoadingService {
  private readonly _pending = signal(0);

  readonly pending = this._pending.asReadonly();
  readonly isLoading = computed(() => this._pending() > 0);

  begin(): void {
    this._pending.update((n) => n + 1);
  }

  done(): void {
    this._pending.update((n) => Math.max(0, n - 1));
  }
}
