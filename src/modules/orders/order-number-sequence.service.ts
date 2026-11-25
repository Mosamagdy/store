import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';

/**
 * QA-0023: at boot, ensure `order_number_seq` is ahead of MAX(EX-#####).
 * Safe after restore/clone when CREATE SEQUENCE IF NOT EXISTS left a stale start.
 */
@Injectable()
export class OrderNumberSequenceService implements OnModuleInit {
  private readonly logger = new Logger(OrderNumberSequenceService.name);

  constructor(private readonly prisma: PrismaService) {}

  async onModuleInit(): Promise<void> {
    try {
      await this.ensureAheadOfMax();
    } catch (err) {
      this.logger.warn(
        `order_number_seq boot check skipped: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  async ensureAheadOfMax(): Promise<{ maxN: number; lastValue: number }> {
    const rows = await this.prisma.$queryRaw<{ max_n: bigint | number | null }[]>`
      SELECT COALESCE(
               MAX(CASE WHEN "orderNumber" ~ '^EX-[0-9]+'
                        THEN NULLIF(regexp_replace("orderNumber", '^EX-([0-9]+).*$', '\\1'), '')::bigint
                        END),
               0
             ) AS max_n
        FROM "Order"
    `;
    const maxN = Number(rows[0]?.max_n ?? 0);

    const seqRows = await this.prisma.$queryRaw<{ last_value: bigint | number }[]>`
      SELECT last_value FROM order_number_seq
    `;
    const lastValue = Number(seqRows[0]?.last_value ?? 0);

    if (maxN > lastValue) {
      await this.prisma.$executeRawUnsafe(
        `SELECT setval('order_number_seq', ${Math.trunc(maxN)}, true)`,
      );
      this.logger.warn(
        `order_number_seq was behind MAX order number (${lastValue} < ${maxN}); setval applied`,
      );
      return { maxN, lastValue: maxN };
    }

    return { maxN, lastValue };
  }
}
