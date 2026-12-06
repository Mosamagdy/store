import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import {
  buildPaginated,
  type Paginated,
} from '../../common/dto/paginated-response.dto.js';
import type { ListAuditLogsQueryDto } from './dto/list-audit-logs-query.dto.js';

export interface AuditLogRow {
  id: string;
  at: string;
  entity: string;
  entityId: string;
  action: string;
  actorType: string;
  /** Display name of the admin who made the change, when the actor still exists. */
  actor: string | null;
  /**
   * Names of the fields the change touched — never the values. `before`/`after`
   * are full row snapshots (prices, stock, customer addresses), so shipping them
   * to every admin screen would balloon the payload and leak unrelated data.
   */
  changedFields: string[];
}

type AuditRow = {
  id: string;
  entity: string;
  entityId: string;
  action: string;
  actorType: string;
  after: unknown;
  createdAt: Date;
  user: { name: string | null; email: string | null } | null;
};

/**
 * Read side of the audit trail. `AuditService` only writes, which is why the
 * panel labelled "سجل التعديلات والأنشطة" had nothing to show: no code could
 * ever have read the table back.
 */
@Injectable()
export class AuditQueryService {
  constructor(private readonly prisma: PrismaService) {}

  async list(query: ListAuditLogsQueryDto): Promise<Paginated<AuditLogRow>> {
    const where = {
      ...(query.entity ? { entity: query.entity } : {}),
      ...(query.entityId ? { entityId: query.entityId } : {}),
    };

    const [rows, total] = await this.prisma.$transaction([
      this.prisma.auditLog.findMany({
        where,
        select: {
          id: true,
          entity: true,
          entityId: true,
          action: true,
          actorType: true,
          after: true,
          createdAt: true,
          user: { select: { name: true, email: true } },
        },
        orderBy: { createdAt: query.order === 'asc' ? 'asc' : 'desc' },
        skip: query.skip,
        take: query.limit,
      }),
      this.prisma.auditLog.count({ where }),
    ]);

    return buildPaginated(
      rows.map((r) => this.toRow(r)),
      total,
      query.page,
      query.limit,
    );
  }

  private toRow(r: AuditRow): AuditLogRow {
    return {
      id: r.id,
      at: r.createdAt.toISOString(),
      entity: r.entity,
      entityId: r.entityId,
      action: r.action,
      actorType: r.actorType,
      actor: r.user?.name ?? r.user?.email ?? null,
      changedFields: this.changedFields(r.after),
    };
  }

  private changedFields(after: unknown): string[] {
    if (!after || typeof after !== 'object' || Array.isArray(after)) return [];
    return Object.keys(after as Record<string, unknown>)
      // Prisma writes `null` for cleared columns; those are real changes, but
      // bookkeeping fields add noise without telling the reviewer anything.
      .filter((k) => !['updatedAt', 'id', 'passwordHash', 'refreshTokenHash'].includes(k))
      .slice(0, 8);
  }
}
