import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { NgClass } from '@angular/common';
import { NotificationService, ToastKind } from '../../../services/notification.service';
import { LoadingService } from '../../../services/loading.service';

const ICONS: Record<ToastKind, string> = {
  success: '✓',
  error: '✕',
  warning: '⚠',
  info: 'ℹ',
};

/**
 * App-wide overlay host: renders the notification toast queue and a top
 * progress bar driven by the loading interceptor. Mounted once in MainLayout.
 */
@Component({
  selector: 'app-toasts',
  standalone: true,
  imports: [NgClass],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (loading.isLoading()) {
      <div class="progress-bar" role="progressbar" aria-label="جارٍ التحميل"></div>
    }

    <div class="toast-stack" aria-live="polite">
      @for (t of notifications.toasts(); track t.id) {
        <div class="toast" [ngClass]="'toast--' + t.kind">
          <span class="toast__icon">{{ icon(t.kind) }}</span>
          <span class="toast__msg">{{ t.message }}</span>
          <button class="toast__close" type="button" (click)="notifications.dismiss(t.id)" aria-label="إغلاق">
            ×
          </button>
        </div>
      }
    </div>
  `,
  styles: [
    `
      :host {
        position: fixed;
        inset: 0;
        pointer-events: none;
        z-index: 1000;
      }
      .progress-bar {
        position: fixed;
        top: 0;
        left: 0;
        right: 0;
        height: 3px;
        background: linear-gradient(90deg, var(--primary-color), var(--primary-border));
        animation: indeterminate 1.1s ease-in-out infinite;
        transform-origin: left center;
      }
      @keyframes indeterminate {
        0% {
          transform: translateX(-100%) scaleX(0.3);
        }
        50% {
          transform: translateX(0%) scaleX(0.6);
        }
        100% {
          transform: translateX(100%) scaleX(0.3);
        }
      }
      .toast-stack {
        position: fixed;
        bottom: 24px;
        inset-inline-start: 50%;
        transform: translateX(-50%);
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 10px;
        width: min(92vw, 460px);
      }
      .toast {
        pointer-events: auto;
        display: flex;
        align-items: center;
        gap: 10px;
        width: 100%;
        padding: 12px 14px;
        border-radius: var(--radius-md);
        border: 1px solid transparent;
        box-shadow: var(--shadow-lg);
        font-size: 0.92rem;
        animation: toast-in 220ms ease;
      }
      @keyframes toast-in {
        from {
          opacity: 0;
          transform: translateY(12px);
        }
        to {
          opacity: 1;
          transform: translateY(0);
        }
      }
      .toast__icon {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 22px;
        height: 22px;
        border-radius: var(--radius-full);
        font-size: 0.8rem;
        flex-shrink: 0;
      }
      .toast__msg {
        flex: 1;
        line-height: 1.4;
      }
      .toast__close {
        pointer-events: auto;
        background: transparent;
        border: 0;
        font-size: 1.1rem;
        line-height: 1;
        cursor: pointer;
        color: inherit;
        opacity: 0.6;
      }
      .toast__close:hover {
        opacity: 1;
      }
      .toast--success {
        background: var(--success-bg);
        border-color: var(--success-border);
        color: var(--success-color);
      }
      .toast--error {
        background: var(--danger-bg);
        border-color: var(--danger-border);
        color: var(--danger-color);
      }
      .toast--warning {
        background: var(--warning-bg);
        border-color: var(--warning-border);
        color: var(--warning-color);
      }
      .toast--info {
        background: var(--info-bg);
        border-color: var(--info-border);
        color: var(--info-color);
      }
      .toast--success .toast__icon,
      .toast--error .toast__icon,
      .toast--warning .toast__icon,
      .toast--info .toast__icon {
        color: #fff;
      }
      .toast--success .toast__icon {
        background: var(--success-color);
      }
      .toast--error .toast__icon {
        background: var(--danger-color);
      }
      .toast--warning .toast__icon {
        background: var(--warning-color);
      }
      .toast--info .toast__icon {
        background: var(--info-color);
      }
    `,
  ],
})
export class ToastsComponent {
  readonly notifications = inject(NotificationService);
  readonly loading = inject(LoadingService);

  icon(kind: ToastKind): string {
    return ICONS[kind];
  }
}
