import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import Redis from 'ioredis';

/** Distributed cron guard: `SET key NX PX` when Redis is configured. */
@Injectable()
export class CronLockService {
  private readonly logger = new Logger(CronLockService.name);

  constructor(private readonly config: ConfigService) {}

  /**
   * Runs `fn` when this instance holds the lock. Without Redis every instance
   * runs the job (dev / single-node); with Redis only one winner proceeds.
   */
  async runExclusive(
    lockKey: string,
    ttlMs: number,
    fn: () => Promise<unknown>,
  ): Promise<void> {
    const url = this.config.get<string>('infra.redisUrl')?.trim();
    if (!url) {
      await fn();
      return;
    }

    const redis = new Redis(url, { maxRetriesPerRequest: 1, lazyConnect: true });
    const token = randomUUID();
    try {
      await redis.connect();
      const acquired = await redis.set(lockKey, token, 'PX', ttlMs, 'NX');
      if (acquired !== 'OK') return;
      await fn();
    } catch (err) {
      this.logger.warn(
        `Cron lock ${lockKey} unavailable: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      try {
        await redis.eval(
          `if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end`,
          1,
          lockKey,
          token,
        );
      } catch {
        // best effort release
      }
      redis.disconnect();
    }
  }
}