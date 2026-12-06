import { Injectable, NotFoundException } from '@nestjs/common';
import { NotificationSeverity } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service.js';
import type { ListAdminNotificationsQueryDto } from './dto/list-admin-notifications-query.dto.js';

export interface AdminNotificationRow {
  id: string;
  event: string;
  title: string;
  body: string | null;
  severity: NotificationSeverity;
  link: string | null;
  refType: string | null;
  refId: string | null;
  isRead: boolean;
  createdAt: string;
}

/**
 * Reads and mutates the admin inbox. Nothing here invents content: rows only
 * exist because a driver persisted a real domain event, so an empty table
 * renders as an honest empty state in the bell.
 */
@Injectable()
export class AdminNotificationsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(query: ListAdminNotificationsQueryDto): Promise<{
    data: AdminNotificationRow[];
    meta: {
      page: number;
      limit: number;
      total: number;
      totalPages: number;
      unreadCount: number;
    };
  }> {
    const where = query.state === 'unread' ? { readAt: null } : {};

    const [rows, total, unreadCount] = await this.prisma.$transaction([
      this.prisma.adminNotification.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: query.skip,
        take: query.limit,
      }),
      this.prisma.adminNotification.count({ where }),
      this.prisma.adminNotification.count({ where: { readAt: null } }),
    ]);

    return {
      data: rows.map((r) => this.toRow(r)),
      meta: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
        unreadCount,
      },
    };
  }

  async unreadCount(): Promise<{ unreadCount: number }> {
    return { unreadCount: await this.prisma.adminNotification.count({ where: { readAt: null } }) };
  }

  /** Idempotent: marking an already-read row returns the same row, not 409. */
  async markRead(id: string): Promise<AdminNotificationRow> {
    const existing = await this.prisma.adminNotification.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Notification not found');
    if (existing.readAt) return this.toRow(existing);

    const updated = await this.prisma.adminNotification.update({
      where: { id },
      data: { readAt: new Date() },
    });
    return this.toRow(updated);
  }

  async markAllRead(): Promise<{ updated: number }> {
    const { count } = await this.prisma.adminNotification.updateMany({
      where: { readAt: null },
      data: { readAt: new Date() },
    });
    return { updated: count };
  }

  private toRow(r: {
    id: string;
    event: string;
    title: string;
    body: string | null;
    severity: NotificationSeverity;
    link: string | null;
    refType: string | null;
    refId: string | null;
    readAt: Date | null;
    createdAt: Date;
  }): AdminNotificationRow {
    return {
      id: r.id,
      event: r.event,
      title: r.title,
      body: r.body,
      severity: r.severity,
      link: r.link,
      refType: r.refType,
      refId: r.refId,
      isRead: r.readAt !== null,
      createdAt: r.createdAt.toISOString(),
    };
  }
}
