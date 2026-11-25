import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { ProductStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { CronLockService } from './cron-lock.service.js';

/**
 * Every minute: publish products that were scheduled and have reached their
 * time. The update is conditional on status = SCHEDULED, so a concurrent admin
 * edit (e.g. archiving or re-scheduling) can never be overwritten blindly.
 */
@Injectable()
export class ActivateScheduledProductsJob {
  private readonly logger = new Logger(ActivateScheduledProductsJob.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly cronLock: CronLockService,
  ) {}

  @Interval(60_000)
  async handle(): Promise<void> {
    await this.cronLock.runExclusive('cron:activate-scheduled-products', 55_000, () =>
      this.run(),
    );
  }

  private async run(): Promise<void> {
    const now = new Date();
    const due = await this.prisma.product.findMany({
      where: {
        status: ProductStatus.SCHEDULED,
        scheduledAt: { lte: now },
        deletedAt: null,
      },
      select: { id: true, nameEn: true },
      take: 200,
      orderBy: { scheduledAt: 'asc' },
    });
    if (due.length === 0) return;

    let activated = 0;
    for (const product of due) {
      const claimed = await this.prisma.product.updateMany({
        where: { id: product.id, status: ProductStatus.SCHEDULED },
        data: {
          status: ProductStatus.LIVE,
          publishedAt: now,
          scheduledAt: null,
        },
      });
      if (claimed.count === 1) activated += 1;
    }
    if (activated > 0) {
      this.logger.log(`Activated ${activated} scheduled product(s)`);
    }
  }
}
