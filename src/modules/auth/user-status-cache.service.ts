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

  private sessionEpochKey(userId: string): string {
    return `user:sessionEpoch:${userId}`;
  }

  private get accessTtlSec(): number {
    const ttl = Number(this.config.get<number>('auth.accessTtl'));
    return Number.isFinite(ttl) && ttl >= 1 ? Math.trunc(ttl) : 900;
  }

  async getSessionEpoch(userId: string): Promise<number> {
    if (!this.redis) return 0;
    try {
      const raw = await this.redis.get(this.sessionEpochKey(userId));
      if (raw === null) return 0;
      const n = Number(raw);
      return Number.isFinite(n) ? n : 0;
    } catch (err) {
      this.logger.warn(`Redis session epoch read failed: ${String(err)}`);
      return 0;
    }
  }

  /** Bump session epoch after password reset, logout-all, or block — invalidates prior access JWTs. */
  async bumpSessionEpoch(userId: string): Promise<number> {
    if (!this.redis) return 0;
    try {
      const key = this.sessionEpochKey(userId);
      const value = await this.redis.incr(key);
      await this.redis.expire(key, this.accessTtlSec + 60);
      return value;
    } catch (err) {
      this.logger.warn(`Redis session epoch bump failed: ${String(err)}`);
      return 0;
    }
  }

  /** After password reset, logout-all, or block — reject access JWTs from prior sessions. */
  async invalidateAccessTokens(userId: string): Promise<void> {
    await this.bumpSessionEpoch(userId);
  }

  async matchesSessionEpoch(userId: string, epoch?: number): Promise<boolean> {
    if (!this.redis) return true;
    try {
      const raw = await this.redis.get(this.sessionEpochKey(userId));
      if (raw === null) return true;
      const stored = Number(raw);
      if (!Number.isFinite(stored)) return true;
      return Number(epoch ?? 0) === stored;
    } catch (err) {
      this.logger.warn(`Redis session epoch read failed: ${String(err)}`);
      return true;
    }
  }
}