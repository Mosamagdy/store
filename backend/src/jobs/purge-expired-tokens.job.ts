import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { TokenType } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { CronLockService } from './cron-lock.service.js';

/** Carts (guest or abandoned) older than this are purged with their items. */
const CART_RETENTION_DAYS = 30;

/**
 * Every 6 hours: housekeeping for short-lived credentials and stale carts.
 *  - REFRESH / PASSWORD_RESET tokens: soft-revoked once expired (kept for the
 *    reuse-detection audit trail).
 *  - CLAIM tokens: hard-deleted once expired — they grant account creation on
 *    a guest order and must not outlive their purpose.
 *  - Carts: guest carts past their explicit expiry, and any cart untouched
 *    for 30 days, are deleted (cascade removes items).
 */
@Injectable()
export class PurgeExpiredTokensJob {
  private readonly logger = new Logger(PurgeExpiredTokensJob.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly cronLock: CronLockService,
  ) {}

  @Interval(6 * 60 * 60 * 1000)
  async handle(): Promise<void> {
    await this.cronLock.runExclusive('cron:purge-expired-tokens', 5 * 60 * 60_000, () =>
      this.run(),
    );
  }

  private async run(): Promise<void> {
    const now = new Date();

    const revoked = await this.prisma.authToken.updateMany({
      where: {
        type: { in: [TokenType.REFRESH, TokenType.PASSWORD_RESET] },
        expiresAt: { lt: now },
        revokedAt: null,
      },
      data: { revokedAt: now },
    });

    const claims = await this.prisma.authToken.deleteMany({
      where: { type: TokenType.CLAIM, expiresAt: { lt: now } },
    });

    const cartCutoff = new Date(now.getTime() - CART_RETENTION_DAYS * 86_400_000);
    const expiredGuestCarts = await this.prisma.cart.deleteMany({
      where: { userId: null, expiresAt: { not: null, lt: now } },
    });
    const staleCarts = await this.prisma.cart.deleteMany({
      where: { updatedAt: { lt: cartCutoff } },
    });

    const total = revoked.count + claims.count + expiredGuestCarts.count + staleCarts.count;
    if (total > 0) {
      this.logger.log(
        `Purged tokens/carts: revoked=${revoked.count} claims=${claims.count} ` +
          `guestCarts=${expiredGuestCarts.count} staleCarts=${staleCarts.count}`,
      );
    }
  }
}
