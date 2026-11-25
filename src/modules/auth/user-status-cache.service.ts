import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import { PrismaService } from '../../prisma/prisma.service.js';

/** Cache TTL for user ACTIVE/BLOCKED. Documented 30s; callers must bust on status/password change. */
export const USER_STATUS_CACHE_TTL_SEC = 30;

const TTL_SEC = USER_STATUS_CACHE_TTL_SEC;

/** Short-lived cache so JWT validation sees account blocks within {@link USER_STATUS_CACHE_TTL_SEC}. */
@Injectable()
export class UserStatusCacheService {
  private readonly logger = new Logger(UserStatusCacheService.name);
  private redis: Redis | null = null;

  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    const url = this.config.get<string>('infra.redisUrl')?.trim() ?? '';
    if (url) {
      try {
        this.redis = new Redis(url, { maxRetriesPerRequest: 1, lazyConnect: true });
        void this.redis.connect().catch(() => {
          this.redis = null;
        });
      } catch {
        this.redis = null;
      }
    }
  }

  async isActive(userId: string): Promise<boolean> {
    const key = `user:status:${userId}`;
    if (this.redis) {
      try {
        const cached = await this.redis.get(key);
        if (cached === 'ACTIVE') return true;
        if (cached === 'BLOCKED') return false;
      } catch (err) {
        this.logger.warn(`Redis user status read failed: ${String(err)}`);
      }
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { status: true },
    });
    const active = user?.status === 'ACTIVE';
    if (this.redis && user) {
      try {
        await this.redis.set(key, user.status, 'EX', TTL_SEC);
      } catch {
        // ignore cache write failures
      }
    }
    return active;
  }

  async bust(userId: string): Promise<void> {
    if (!this.redis) return;
    try {
      await this.redis.del(`user:status:${userId}`);
    } catch {
      // ignore
    }
  }
}