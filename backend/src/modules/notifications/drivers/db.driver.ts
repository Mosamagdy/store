import { Injectable } from '@nestjs/common';
import type { NotificationPayload } from '../events.js';
import type { NotificationDriver } from './notification-driver.interface.js';
import { buildDraft } from '../notification-templates.js';
import { PrismaService } from '../../../prisma/prisma.service.js';

/**
 * Persists admin-facing alerts into `AdminNotification` so the dashboard bell
 * reads real rows instead of a hardcoded badge.
 *
 * LOW_STOCK is de-duplicated on the unread row for the same product: an admin
 * who has not yet dismissed "Paracetamol is low" does not need a new copy every
 * time the ledger touches that SKU.
 */
@Injectable()
export class DbDriver implements NotificationDriver {
  readonly name = 'db';

  constructor(private readonly prisma: PrismaService) {}

  async send(payload: NotificationPayload): Promise<void> {
    const draft = buildDraft(payload);

    if (draft.event === 'LOW_STOCK' && draft.refId) {
      const existing = await this.prisma.adminNotification.findFirst({
        where: { event: 'LOW_STOCK', refId: draft.refId, readAt: null },
        select: { id: true },
      });
      if (existing) return;
    }

    await this.prisma.adminNotification.create({
      data: {
        event: draft.event,
        title: draft.title,
        body: draft.body,
        severity: draft.severity,
        link: draft.link,
        refType: draft.refType,
        refId: draft.refId,
        ...(draft.meta ? { meta: draft.meta } : {}),
      },
    });
  }
}
