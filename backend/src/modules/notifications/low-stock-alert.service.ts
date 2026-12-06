import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { productIdsAtOrBelowOwnThreshold } from '../inventory/stock-state.query.js';
import { NotificationEvents } from './events.js';
import { NotificationsService } from './notifications.service.js';

/** Upper bound on how many shelves one scan may report, so the inbox cannot be flooded. */
const MAX_ALERTS_PER_SCAN = 50;

/**
 * Turns a real inventory condition into an admin alert.
 *
 * The query is the same one the dashboard already trusts: a product is worth
 * shouting about when its available stock has fallen to or below *its own*
 * `lowStockThreshold`, never a hard-coded ceiling. Writing goes through
 * `NotificationsService`, so the wording lives in exactly one place
 * (`notification-templates.ts`) and the DbDriver keeps de-duplicating rows the
 * admin has not dismissed yet — re-running a scan is free.
 */
@Injectable()
export class LowStockAlertService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  async scan(): Promise<{ candidates: number; dispatched: number }> {
    const lowIds = await productIdsAtOrBelowOwnThreshold(this.prisma);
    if (lowIds.length === 0) return { candidates: 0, dispatched: 0 };

    const products = await this.prisma.product.findMany({
      where: { status: 'LIVE', deletedAt: null, id: { in: lowIds } },
      select: {
        id: true,
        sku: true,
        nameEn: true,
        availableStock: true,
        lowStockThreshold: true,
      },
      orderBy: { availableStock: 'asc' },
      take: MAX_ALERTS_PER_SCAN,
    });

    for (const p of products) {
      await this.notifications.emit(NotificationEvents.LOW_STOCK, {
        productId: p.id,
        sku: p.sku,
        productName: p.nameEn,
        availableStock: p.availableStock,
        lowStockThreshold: p.lowStockThreshold,
      });
    }

    return { candidates: products.length, dispatched: products.length };
  }
}
