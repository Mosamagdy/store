import { Injectable, OnModuleInit, Logger } from '@nestjs/common';
import { PrismaClient, Prisma } from '@prisma/client';

/** Interactive-transaction options as the generated client accepts them. */
export type TxOptions = {
  maxWait?: number;
  timeout?: number;
  isolationLevel?: Prisma.TransactionIsolationLevel;
};

/**
 * Time budget for interactive transactions.
 *
 * Prisma's defaults (2 s to get a connection, 5 s of work) assume a local
 * database. This app talks to a hosted Postgres through a session-mode pooler,
 * where one checkout is ~20 round trips and legitimately needs more than 5 s
 * once several orders are placed at the same time. The failure mode of the
 * default is P2028 "Transaction already closed", which turns a perfectly valid
 * request into an INTERNAL error and — because the transaction is rolled back —
 * loses an order that the customer was charged nothing for.
 */
export const TX_TIMEOUTS = {
  maxWait: 5_000,
  timeout: 20_000,
} as const satisfies TxOptions;

/**
 * Single PrismaClient for the app. Multi-step writes must go through `tx()`
 * so every service uses the same transactional entry point.
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit {
  private readonly logger = new Logger(PrismaService.name);

  async onModuleInit(): Promise<void> {
    try {
      await this.$connect();
      this.logger.log('Database connection established');
    } catch (err) {
      // Surfacing the failure is intentional (fail fast on boot); the error is
      // re-thrown without connection details.
      this.logger.error('Database connection failed');
      throw err;
    }
  }

  /** Convenience passthrough for interactive transactions. */
  tx<T>(
    fn: (tx: Prisma.TransactionClient) => Promise<T>,
    options: TxOptions = TX_TIMEOUTS,
  ): Promise<T> {
    return this.$transaction(fn, options);
  }
}
