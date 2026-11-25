import { Injectable, Logger, OnApplicationShutdown, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ThrottlerStorage, ThrottlerStorageService } from '@nestjs/throttler';
import Redis from 'ioredis';
import { isFailClosedKey } from './fail-closed-throttle-key.js';

export { markFailClosedKey, isFailClosedKey, FAIL_CLOSED_PREFIX } from './fail-closed-throttle-key.js';

type ThrottlerHitRecord = {
  totalHits: number;
  timeToExpire: number;
  isBlocked: boolean;
  timeToBlockExpire: number;
};

const KEY_PREFIX = 'throttle:';
const BLOCK_PREFIX = 'throttle-block:';

/**
 * Atomic INCR + PEXPIRE (+ optional block). KEYS[1]=counter KEYS[2]=block
 * ARGV: ttlMs, limit, blockDurationMs
 * Returns: {totalHits, timeToExpireSec, isBlocked, timeToBlockExpireSec}
 */
const INCR_LUA = `
local counter = KEYS[1]
local blockKey = KEYS[2]
local ttl = tonumber(ARGV[1])
local limit = tonumber(ARGV[2])
local blockMs = tonumber(ARGV[3])

local blockPttl = redis.call('PTTL', blockKey)
if blockPttl > 0 then
  local hits = tonumber(redis.call('GET', counter) or '0')
  return { hits + 1, math.ceil(blockPttl / 1000), 1, math.ceil(blockPttl / 1000) }
end

local total = redis.call('INCR', counter)
if total == 1 then
  redis.call('PEXPIRE', counter, ttl)
end
local pttl = redis.call('PTTL', counter)
if pttl < 0 then
  redis.call('PEXPIRE', counter, ttl)
  pttl = ttl
end

local blocked = 0
local blockExpire = 0
if total > limit then
  blocked = 1
  if blockMs > 0 then
    redis.call('SET', blockKey, '1', 'PX', blockMs)
    blockExpire = math.ceil(blockMs / 1000)
  else
    blockExpire = math.ceil(pttl / 1000)
  end
end

return { total, math.ceil(pttl / 1000), blocked, blockExpire }
`;

/**
 * Distributed rate-limit storage. Uses Redis when `infra.redisUrl` is set.
 * Auth-sensitive keys (prefix {@link FAIL_CLOSED_PREFIX}) fail closed on Redis outage;
 * other keys fall back to in-memory storage with a loud warning.
 */
@Injectable()
export class RedisThrottlerStorage implements ThrottlerStorage, OnApplicationShutdown {
  private readonly logger = new Logger(RedisThrottlerStorage.name);
  private readonly fallback = new ThrottlerStorageService();
  private redis: Redis | null = null;
  private readonly wantRedis: boolean;

  constructor(private readonly config: ConfigService) {
    const url = this.config.get<string>('infra.redisUrl')?.trim();
    this.wantRedis = Boolean(url);
    if (url) {
      this.redis = new Redis(url, { maxRetriesPerRequest: 1, lazyConnect: true });
      void this.redis.connect().catch((err) => {
        this.logger.error(`Redis throttler unavailable: ${String(err)}`);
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
    const failClosed = isFailClosedKey(key);
    if (!this.redis) {
      if (failClosed && this.wantRedis) {
        this.logger.error(
          `Fail-closed throttle denied (Redis down): ${throttlerName}:${key}`,
        );
        throw new ServiceUnavailableException('Rate limiter unavailable');
      }
      if (failClosed && !this.wantRedis) {
        // Dev without Redis: still enforce via memory.
        return this.fallback.increment(key, ttl, limit, blockDuration, throttlerName);
      }
      this.logger.error(
        `Redis throttler missing — fail-open memory fallback for ${throttlerName}:${key}`,
      );
      return this.fallback.increment(key, ttl, limit, blockDuration, throttlerName);
    }

    try {
      return await this.incrementRedis(key, ttl, limit, blockDuration, throttlerName);
    } catch (err) {
      if (err instanceof ServiceUnavailableException) throw err;
      this.logger.error(`Redis throttler increment failed: ${String(err)}`);
      if (failClosed) {
        throw new ServiceUnavailableException('Rate limiter unavailable');
      }
      this.logger.error(
        `Fail-open memory fallback after Redis error for ${throttlerName}:${key}`,
      );
      return this.fallback.increment(key, ttl, limit, blockDuration, throttlerName);
    }
  }

  private async incrementRedis(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<ThrottlerHitRecord> {
    const redisKey = `${KEY_PREFIX}${throttlerName}:${key}`;
    const blockKey = `${BLOCK_PREFIX}${throttlerName}:${key}`;
    const raw = (await this.redis!.eval(
      INCR_LUA,
      2,
      redisKey,
      blockKey,
      String(ttl),
      String(limit),
      String(Math.max(0, blockDuration)),
    )) as [number, number, number, number];

    const [totalHits, timeToExpire, blockedFlag, timeToBlockExpire] = raw;
    return {
      totalHits: Number(totalHits),
      timeToExpire: Math.max(1, Number(timeToExpire)),
      isBlocked: Number(blockedFlag) === 1,
      timeToBlockExpire: Math.max(0, Number(timeToBlockExpire)),
    };
  }

  onApplicationShutdown(): void {
    this.fallback.onApplicationShutdown();
    void this.redis?.quit().catch(() => undefined);
    this.redis = null;
  }
}
