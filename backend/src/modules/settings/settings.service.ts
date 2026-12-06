import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../prisma/prisma.service.js';
import { SETTING_DEFAULTS, type SettingKey } from './settings.keys.js';

interface CacheEntry {
  value: unknown;
  expiresAt: number;
}

/**
 * Typed settings accessor with a short TTL cache. Uses an in-process cache when
 * Redis is not configured, so the app has no hard Redis dependency.
 */
@Injectable()
export class SettingsService {
  private readonly logger = new Logger(SettingsService.name);
  private readonly cache = new Map<string, CacheEntry>();
  private readonly ttlMs: number;

  constructor(
    private readonly prisma: PrismaService,
    config: ConfigService,
  ) {
    this.ttlMs = config.get<number>('cache.settingsTtlMs') ?? 60_000;
  }

  async get<T = unknown>(key: SettingKey): Promise<T> {
    const now = Date.now();
    const hit = this.cache.get(key);
    if (hit && hit.expiresAt > now) return hit.value as T;

    let value: unknown = SETTING_DEFAULTS[key];
    try {
      const row = await this.prisma.setting.findUnique({ where: { key } });
      if (row) value = row.value;
    } catch {
      // DB unavailable: fall back to default rather than failing every request.
      this.logger.warn(`Setting read failed for ${key}; using default`);
    }
    this.cache.set(key, { value, expiresAt: now + this.ttlMs });
    return value as T;
  }

  async number(key: SettingKey): Promise<number> {
    const v = await this.get<number>(key);
    return typeof v === 'number' ? v : Number(v) || 0;
  }

  async boolean(key: SettingKey): Promise<boolean> {
    return Boolean(await this.get<boolean>(key));
  }

  /** Public setter used by admin + seed; invalidates the cache immediately. */
  async set(key: SettingKey, value: unknown): Promise<void> {
    await this.prisma.setting.upsert({
      where: { key },
      create: { key, value: value as object },
      update: { value: value as object },
    });
    this.cache.delete(key);
  }

  async setMany(entries: Record<string, unknown>): Promise<void> {
    await this.prisma.$transaction(
      Object.entries(entries).map(([key, value]) =>
        this.prisma.setting.upsert({
          where: { key },
          create: { key, value: value as object },
          update: { value: value as object },
        }),
      ),
    );
    for (const key of Object.keys(entries)) this.cache.delete(key);
  }

  async publicSnapshot(): Promise<Record<string, unknown>> {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(SETTING_DEFAULTS) as SettingKey[]) {
      out[key] = await this.get(key);
    }
    return out;
  }

  clearCache(): void {
    this.cache.clear();
  }
}
