import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'node:crypto';
import Redis from 'ioredis';

const TTL_SEC = 20;
const KEY_PREFIX = 'catcache:';

/** Short-lived Redis (or in-process) cache for public catalogue GET payloads. */
@Injectable()
export class CatalogueCacheService {
  private readonly logger = new Logger(CatalogueCacheService.name);
  private redis: Redis | null = null;
  private readonly memory = new Map<string, { exp: number; raw: string }>();

  constructor(config: ConfigService) {
    const url = config.get<string>('infra.redisUrl')?.trim() ?? '';
    if (url) {
      this.redis = new Redis(url, { maxRetriesPerRequest: 1, lazyConnect: true });
      void this.redis.connect().catch((err) => {
        this.logger.warn(`Catalogue cache Redis unavailable: ${String(err)}`);
        this.redis = null;
      });
    }
  }

  stableKey(parts: unknown[]): string {
    return createHash('sha256').update(JSON.stringify(parts)).digest('hex');
  }

  async wrap<T>(key: string, factory: () => Promise<T>): Promise<T> {
    const cached = await this.read(key);
    if (cached !== null) {
      try {
        return JSON.parse(cached) as T;
      } catch {
        // corrupt entry — recompute
      }
    }
    const fresh = await factory();
    await this.write(key, JSON.stringify(fresh));
    return fresh;
  }

  private async read(key: string): Promise<string | null> {
    if (this.redis) {
      try {
        return await this.redis.get(`${KEY_PREFIX}${key}`);
      } catch (err) {
        this.logger.warn(`Catalogue cache read failed: ${String(err)}`);
      }
    }
    const row = this.memory.get(key);
    if (row && row.exp > Date.now()) return row.raw;
    return null;
  }

  private async write(key: string, raw: string): Promise<void> {
    if (this.redis) {
      try {
        await this.redis.set(`${KEY_PREFIX}${key}`, raw, 'EX', TTL_SEC);
        return;
      } catch (err) {
        this.logger.warn(`Catalogue cache write failed: ${String(err)}`);
      }
    }
    this.memory.set(key, { exp: Date.now() + TTL_SEC * 1000, raw });
  }

  /** Drop in-process entries; Redis keys expire via TTL / versioned keys. */
  async bustAll(): Promise<void> {
    this.memory.clear();
    if (!this.redis) return;
    try {
      const keys = await this.redis.keys(`${KEY_PREFIX}*`);
      if (keys.length) await this.redis.del(...keys);
    } catch (err) {
      this.logger.warn(`Catalogue cache bust failed: ${String(err)}`);
    }
  }
}