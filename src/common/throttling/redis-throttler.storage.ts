import { Injectable, Logger, OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ThrottlerStorage, ThrottlerStorageService } from '@nestjs/throttler';
import Redis from 'ioredis';

type ThrottlerHitRecord = {
  totalHits: number;
  timeToExpire: number;
  isBlocked: boolean;
  timeToBlockExpire: number;
};

const KEY_PREFIX = 'throttle:';

/**
 * Distributed rate-limit storage. Uses Redis when `infra.redisUrl` is set;
 * otherwise delegates to the in-memory {@link ThrottlerStorageService}.
 */
@Injectable()
export class RedisThrottlerStorage implements ThrottlerStorage, OnApplicationShutdown {
  private readonly logger = new Logger(RedisThrottlerStorage.name);
  private readonly fallback = new ThrottlerStorageService();
  private redis: Redis | null = null;

  constructor(private readonly config: ConfigService) {
    const url = this.config.get<string>('infra.redisUrl')?.trim();
    if (url) {
      this.redis = new Redis(url, { maxRetriesPerRequest: 1, lazyConnect: true });
      void this.redis.connect().catch((err) => {
        this.logger.warn(`Redis throttler unavailable, using memory: ${String(err)}`);
        void this.redis?.quit().catch(() => undefined);
        this.redis = null;
      });
    }
  }

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<ThrottlerHitRecord> {
    if (!this.redis) {
      return this.fallback.increment(key, ttl, limit, blockDuration, throttlerName);
    }
  // blockDuration > 0 is unused today; memory fallback handles it if Redis fails mid-flight.
    try {
      return await this.incrementRedis(key, ttl, limit, throttlerName);
    } catch (err) {
      this.logger.warn(`Redis throttler increment failed: ${String(err)}`);
      return this.fallback.increment(key, ttl, limit, blockDuration, throttlerName);
    }
  }

  private async incrementRedis(
    key: string,
    ttl: number,
    limit: number,
    throttlerName: string,
  ): Promise<ThrottlerHitRecord> {
    const redisKey = `${KEY_PREFIX}${throttlerName}:${key}`;
    const currentRaw = await this.redis!.get(redisKey);
    const current = currentRaw ? Number.parseInt(currentRaw, 10) : 0;
    if (current >= limit) {
      const pttl = await this.redis!.pttl(redisKey);
      const timeToExpire =
        pttl > 0 ? Math.ceil(pttl / 1000) : Math.max(1, Math.ceil(ttl / 1000));
      return {
        totalHits: current + 1,
        timeToExpire,
        isBlocked: true,
        timeToBlockExpire: 0,
      };
    }
    const totalHits = await this.redis!.incr(redisKey);
    if (totalHits === 1) {
      await this.redis!.pexpire(redisKey, ttl);
    }
    const pttl = await this.redis!.pttl(redisKey);
    const timeToExpire =
      pttl > 0 ? Math.ceil(pttl / 1000) : Math.max(1, Math.ceil(ttl / 1000));
    return {
      totalHits,
      timeToExpire,
      isBlocked: false,
      timeToBlockExpire: 0,
    };
  }

  onApplicationShutdown(): void {
    this.fallback.onApplicationShutdown();
    void this.redis?.quit().catch(() => undefined);
    this.redis = null;
  }
}