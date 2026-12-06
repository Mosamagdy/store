import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';

/**
 * QA-0023: at boot, ensure the next `order_number_seq` value is strictly above
 * MAX(EX-#####[-suffix]). `CREATE SEQUENCE IF NOT EXISTS` does not reseed, so a
 * restore can leave `last_value` equal to the max with `is_called = false`
 * (the next `nextval` would reuse that number).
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

  async ensureAheadOfMax(): Promise<{
    maxN: number;
    lastValue: number;
    nextValue: number;
    corrected: boolean;
  }> {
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

    const seqRows = await this.prisma.$queryRaw<{ last_value: bigint | number; is_called: boolean }[]>`
      SELECT last_value, is_called FROM order_number_seq
    `;
    const lastValue = Number(seqRows[0]?.last_value ?? 0);
    const isCalled = readIsCalled(seqRows[0]?.is_called);
    const nextValue = isCalled ? lastValue + 1 : lastValue;

    if (!sequenceIsBehind(maxN, nextValue)) {
      return { maxN, lastValue, nextValue, corrected: false };
    }

    const target = Math.trunc(maxN);
    await this.prisma.$executeRawUnsafe(
      `SELECT setval('order_number_seq', ${target}, true)`,
    );
    this.logger.warn(
      `order_number_seq next value ${nextValue} was not above MAX order number ${maxN}; setval applied`,
    );
    return { maxN, lastValue: target, nextValue: target + 1, corrected: true };
  }
}

/** Next issued value must be strictly greater than the highest existing number. */
export function sequenceIsBehind(maxN: number, nextValue: number): boolean {
  return Number.isSafeInteger(maxN) && maxN >= 1 && nextValue <= maxN;
}

function readIsCalled(value: unknown): boolean {
  return value === true || value === 't' || value === 'true' || value === 1;
}
