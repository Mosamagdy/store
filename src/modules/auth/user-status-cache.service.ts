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

  private accessMinIatKey(userId: string): string {
    return `user:accessMinIat:${userId}`;
  }

  private get accessTtlSec(): number {
    const ttl = Number(this.config.get<number>('auth.accessTtl'));
    return Number.isFinite(ttl) && ttl >= 1 ? Math.trunc(ttl) : 900;
  }

  /** After password reset, logout-all, or block — reject access JWTs issued before now. */
  async invalidateAccessTokens(userId: string): Promise<void> {
    if (!this.redis) return;
    const nowSec = Math.floor(Date.now() / 1000);
    try {
      await this.redis.set(
        this.accessMinIatKey(userId),
        String(nowSec),
        'EX',
        this.accessTtlSec + 60,
      );
    } catch {
      // ignore cache write failures
    }
  }

  async isAccessTokenStillValid(userId: string, iat?: number): Promise<boolean> {
    if (!this.redis) return true;
    try {
      const raw = await this.redis.get(this.accessMinIatKey(userId));
      if (raw === null) return true;
      const minIat = Number(raw);
      if (!Number.isFinite(minIat)) return true;
      // JWT iat is second-granular: require strictly newer than the invalidate second
      // so tokens minted in the same second as password change/reset are rejected.
      if (iat === undefined) return false;
      return iat > minIat;
    } catch (err) {
      this.logger.warn(`Redis access minIat read failed: ${String(err)}`);
      return true;
    }
  }
}