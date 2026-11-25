import { Injectable, Logger } from '@nestjs/common';
import type { NotificationPayload } from '../events.js';
import type { NotificationDriver } from './notification-driver.interface.js';

/**
 * v1 driver: structured log only. No external side effects. Real transports
 * (email / WhatsApp / SMS) implement the same interface and are registered as
 * additional providers without touching call sites.
 */
@Injectable()
export class LogDriver implements NotificationDriver {
  readonly name = 'log';
  private readonly logger = new Logger('Notification');

  async send(payload: NotificationPayload): Promise<void> {
    // Emit event name + ids only; PII (email/phone) is masked to avoid log leakage.
    this.logger.log(
      `${payload.event} order=${payload.orderNumber ?? payload.orderId ?? '-'} ` +
        `to=${this.mask(payload.email)} `,
    );
  }

  private mask(email?: string | null): string {
    if (!email) return '-';
    const [user, domain] = email.split('@');
    if (!domain) return '***';
    return `${(user ?? '').slice(0, 2)}***@${domain}`;
  }
}
