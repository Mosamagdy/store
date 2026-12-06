import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue, Worker, type Job } from 'bullmq';
import type { NotificationPayload } from './events.js';
import type { NotificationDriver } from './drivers/notification-driver.interface.js';

const QUEUE_NAME = 'notifications';

/** Offloads slow notification drivers (log / future email-SMS) behind BullMQ when Redis is set. */
@Injectable()
export class NotificationQueueService implements OnModuleDestroy {
  private readonly logger = new Logger(NotificationQueueService.name);
  private queue: Queue | null = null;
  private worker: Worker | null = null;

  constructor(
    config: ConfigService,
    private readonly asyncDrivers: NotificationDriver[],
  ) {
    const url = config.get<string>('infra.redisUrl')?.trim() ?? '';
    if (!url || asyncDrivers.length === 0) return;
    try {
      const connection = { url, maxRetriesPerRequest: null };
      this.queue = new Queue(QUEUE_NAME, { connection });
      this.worker = new Worker(
        QUEUE_NAME,
        async (job: Job<NotificationPayload>) => this.deliver(job.data),
        { connection, concurrency: 5 },
      );
      this.worker.on('failed', (job, err) => {
        this.logger.warn(`Notification job ${job?.id} failed: ${String(err)}`);
      });
    } catch (err) {
      this.logger.warn(`BullMQ unavailable: ${String(err)}`);
      this.queue = null;
      this.worker = null;
    }
  }

  async enqueue(payload: NotificationPayload): Promise<void> {
    if (this.queue) {
      await this.queue.add('send', payload, {
        removeOnComplete: 200,
        removeOnFail: 500,
        attempts: 3,
        backoff: { type: 'exponential', delay: 2000 },
      });
      return;
    }
    await this.deliver(payload);
  }

  private async deliver(payload: NotificationPayload): Promise<void> {
    await Promise.allSettled(
      this.asyncDrivers.map(async (driver) => {
        try {
          await driver.send(payload);
        } catch (err) {
          this.logger.warn(`Driver ${driver.name} failed: ${String(err)}`);
        }
      }),
    );
  }

  async onModuleDestroy(): Promise<void> {
    await this.worker?.close();
    await this.queue?.close();
  }
}