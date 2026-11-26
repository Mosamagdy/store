import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { EventEmitter } from 'node:events';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import { CatalogVersionService } from './catalog-version.service.js';
import { StorefrontRevalidateClient } from './storefront-revalidate.client.js';
import { CatalogueCacheService } from '../catalogue/catalogue-cache.service.js';

/** Catalogue / admin domain events published after successful commits. */
export type DomainEventType =
  | 'product.updated'
  | 'product.removed'
  | 'stock.changed'
  | 'catalog.version'
  | 'order.created'
  | 'order.status_changed'
  | 'stock.low'
  | 'payment.paid'
  | 'payment.refund_required';

export interface DomainEvent<T = Record<string, unknown>> {
  type: DomainEventType;
  payload: T;
  id?: string;
  at?: string;
}

const CHANNEL = 'exir:domain-events';

const CATALOGUE_BUMP: ReadonlySet<DomainEventType> = new Set([
  'product.updated',
  'product.removed',
  'stock.changed',
]);

/**
 * Typed publisher. Uses Redis pub/sub when REDIS_URL is set; otherwise an
 * in-process EventEmitter (dev / unit tests). SSE subscribers attach via onEvent.
 */
@Injectable()
export class DomainEventsService implements OnModuleDestroy {
  private readonly logger = new Logger(DomainEventsService.name);
  private readonly local = new EventEmitter();
  private publisher: Redis | null = null;
  private subscriber: Redis | null = null;

  constructor(
    config: ConfigService,
    private readonly catalogVersion: CatalogVersionService,
    private readonly revalidate: StorefrontRevalidateClient,
    private readonly catalogueCache: CatalogueCacheService,
  ) {
    // SSE fan-out registers one listener per connection; avoid spurious warnings.
    this.local.setMaxListeners(0);
    const url = config.get<string>('infra.redisUrl')?.trim() ?? '';
    if (url) {
      try {
        this.publisher = new Redis(url, { maxRetriesPerRequest: 1, lazyConnect: true });
        this.subscriber = new Redis(url, { maxRetriesPerRequest: 1, lazyConnect: true });
        void this.publisher.connect().catch((err) => {
          this.logger.warn(`Redis pub unavailable: ${String(err)}`);
          this.publisher = null;
        });
        void this.subscriber
          .connect()
          .then(async () => {
            await this.subscriber!.subscribe(CHANNEL);
            this.subscriber!.on('message', (_ch, message) => {
              try {
                const event = JSON.parse(message) as DomainEvent;
                this.local.emit('event', event);
                this.local.emit(event.type, event);
              } catch {
                // ignore malformed
              }
            });
          })
          .catch((err) => {
            this.logger.warn(`Redis sub unavailable: ${String(err)}`);
            this.subscriber = null;
          });
      } catch {
        this.publisher = null;
        this.subscriber = null;
      }
    }
  }

  async publish(
    type: DomainEventType,
    payload: object,
  ): Promise<void> {
    const event: DomainEvent<Record<string, unknown>> = {
      type,
      payload: payload as Record<string, unknown>,
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
      at: new Date().toISOString(),
    };
    this.emitLocal(event);
    if (this.publisher) {
      try {
        await this.publisher.publish(CHANNEL, JSON.stringify(event));
      } catch (err) {
        this.logger.warn(`Failed to publish ${type}: ${String(err)}`);
      }
    }

    if (CATALOGUE_BUMP.has(type)) {
      const version = await this.catalogVersion.bump();
      const versionEvent: DomainEvent<{ version: number }> = {
        type: 'catalog.version',
        payload: { version },
        id: `v-${version}`,
        at: new Date().toISOString(),
      };
      this.emitLocal(versionEvent);
      if (this.publisher) {
        try {
          await this.publisher.publish(CHANNEL, JSON.stringify(versionEvent));
        } catch {
          // ignore
        }
      }
      const slugValue = (payload as Record<string, unknown>).slug;
      const slug = typeof slugValue === 'string' ? slugValue : undefined;
      void this.catalogueCache.bustAll();
      this.revalidate.enqueue({
        // Storefront tags both `products` and `catalog` on list fetches.
        tags: [
          'products',
          'catalog',
          'categories',
          'product-slugs',
          ...(slug ? [`product:${slug}`] : []),
        ],
      });
    }
  }

  /** In-process subscribe (SSE layer / tests). */
  onEvent(listener: (event: DomainEvent) => void): () => void {
    this.local.on('event', listener);
    return () => this.local.off('event', listener);
  }

  /** In-process listener count — used by soak tests to prove cleanup (QA-0022). */
  listenerCount(): number {
    return this.local.listenerCount('event');
  }

  private emitLocal(event: DomainEvent): void {
    this.local.emit('event', event);
    this.local.emit(event.type, event);
  }

  async onModuleDestroy(): Promise<void> {
    this.local.removeAllListeners();
    const quit = async (client: Redis | null) => {
      if (!client) return;
      try {
        await client.quit();
      } catch {
        client.disconnect();
      }
    };
    await quit(this.subscriber);
    await quit(this.publisher);
    this.subscriber = null;
    this.publisher = null;
  }
}
