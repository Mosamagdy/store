import { Inject, Injectable, Logger } from '@nestjs/common';
import type { NotificationDriver } from './drivers/notification-driver.interface.js';
import { NOTIFICATION_DRIVERS } from './notification.tokens.js';
import type { NotificationEvent, NotificationPayload } from './events.js';

/**
 * Fan-out of domain events to all registered drivers. Best-effort: a failing
 * driver never breaks the business transaction that emitted the event.
 */
@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    @Inject(NOTIFICATION_DRIVERS) private readonly drivers: NotificationDriver[],
  ) {}

  async emit(event: NotificationEvent, payload: Omit<NotificationPayload, 'event'>): Promise<void> {
    const full: NotificationPayload = { event, ...payload };
    await Promise.allSettled(
      this.drivers.map(async (driver) => {
        try {
          await driver.send(full);
        } catch {
          this.logger.warn(`Notification driver "${driver.name}" failed for ${event}`);
        }
      }),
    );
  }
}
