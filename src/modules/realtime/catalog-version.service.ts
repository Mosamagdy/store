import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import { PrismaService } from '../../prisma/prisma.service.js';

const REDIS_KEY = 'exir:catalog:version';
const SETTING_KEY = 'catalogVersion';

/**
 * Monotonic catalogue version. Prefers Redis INCR; falls back to a Setting row
 * so multi-instance and Redis-less dev both stay consistent.
 */
@Injectable()
export class CatalogVersionService implements OnModuleInit {
  private readonly logger = new Logger(CatalogVersionService.name);
  private redis: Redis | null = null;
  private memoryVersion = 0;

  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    const url = this.config.get<string>('infra.redisUrl')?.trim() ?? '';
    if (url) {
      try {
        this.redis = new Redis(url, { maxRetriesPerRequest: 1, lazyConnect: true });
        void this.redis.connect().catch((err) => {
          this.logger.warn(`Catalog version Redis unavailable: ${String(err)}`);
          this.redis = null;
        });
      } catch {
        this.redis = null;
      }
    }
  }

  async onModuleInit(): Promise<void> {
    try {
      const current = await this.get();
      this.memoryVersion = current;
    } catch (err) {
      this.logger.warn(`Catalog version init failed: ${String(err)}`);
    }
  }

  async get(): Promise<number> {
    if (this.redis) {
      try {
        const raw = await this.redis.get(REDIS_KEY);
        if (raw) {
          const n = Number.parseInt(raw, 10);
          if (Number.isFinite(n)) return n;
        }
      } catch {
        // fall through
      }
    }
    const row = await this.prisma.setting.findUnique({ where: { key: SETTING_KEY } });
    const fromDb = typeof row?.value === 'number' ? row.value : Number(row?.value ?? 0);
    if (Number.isFinite(fromDb) && fromDb > 0) return fromDb;
    return this.memoryVersion;
  }

  async bump(): Promise<number> {
    let next = 0;
    if (this.redis) {
      try {
        next = await this.redis.incr(REDIS_KEY);
        this.memoryVersion = next;
        void this.persistSetting(next);
        return next;
      } catch (err) {
        this.logger.warn(`Catalog version Redis INCR failed: ${String(err)}`);
      }
    }
    const current = await this.get();
    next = current + 1;
    this.memoryVersion = next;
    await this.persistSetting(next);
    return next;
  }

  private async persistSetting(version: number): Promise<void> {
    try {
      await this.prisma.setting.upsert({
        where: { key: SETTING_KEY },
        create: { key: SETTING_KEY, value: version },
        update: { value: version },
      });
    } catch (err) {
      this.logger.warn(`Catalog version Setting persist failed: ${String(err)}`);
    }
  }
}
