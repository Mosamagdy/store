import { Injectable, Logger } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service.js';
import { redactSensitive } from '../../common/utils/redact.util.js';

export interface AuditInput {
  entity: string;
  entityId: string;
  action: string;
  before?: unknown;
  after?: unknown;
  userId?: string | null;
  actorType?: 'ADMIN' | 'CUSTOMER' | 'SYSTEM' | 'JOB';
  requestId?: string;
  /** Optional transaction to write within (keeps audit atomic with the change). */
  tx?: Prisma.TransactionClient;
}

/**
 * Append-only audit writer. Never throws to callers: an audit failure must not
 * roll back or fail a business operation, so errors are logged and swallowed.
 */
@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly prisma: PrismaService) {}

  async log(input: AuditInput): Promise<void> {
    const client = input.tx ?? this.prisma;
    try {
      await client.auditLog.create({
        data: {
          entity: input.entity,
          entityId: input.entityId,
          action: input.action,
          before:
            input.before === undefined
              ? undefined
              : (redactSensitive(input.before) as Prisma.InputJsonValue),
          after:
            input.after === undefined
              ? undefined
              : (redactSensitive(input.after) as Prisma.InputJsonValue),
          userId: input.userId ?? null,
          actorType: input.actorType ?? 'ADMIN',
          requestId: input.requestId,
        },
      });
    } catch (err) {
      this.logger.warn(`Audit write failed for ${input.entity}:${input.entityId} (${input.action})`);
      void err;
    }
  }
}
