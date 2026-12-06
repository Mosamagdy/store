import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NotificationsService } from './notifications.service.js';
import { AdminNotificationsService } from './admin-notifications.service.js';
import { AdminNotificationsController } from './admin-notifications.controller.js';
import { LogDriver } from './drivers/log.driver.js';
import { DbDriver } from './drivers/db.driver.js';
import { LowStockAlertService } from './low-stock-alert.service.js';
import { NOTIFICATION_DRIVERS } from './notification.tokens.js';
import { NotificationQueueService } from './notification-queue.service.js';

@Global()
@Module({
  controllers: [AdminNotificationsController],
  providers: [
    LogDriver,
    DbDriver,
    {
      provide: NOTIFICATION_DRIVERS,
      // `db` is what makes the admin bell real: it persists every domain event.
      // Add email/WhatsApp/SMS drivers here as they are implemented.
      useFactory: (log: LogDriver, db: DbDriver) => [log, db],
      inject: [LogDriver, DbDriver],
    },
    {
      provide: NotificationQueueService,
      inject: [ConfigService, LogDriver],
      useFactory: (config: ConfigService, log: LogDriver) =>
        new NotificationQueueService(config, [log]),
    },
    NotificationsService,
    AdminNotificationsService,
    LowStockAlertService,
  ],
  exports: [NotificationsService, AdminNotificationsService, LowStockAlertService],
})
export class NotificationsModule {}
