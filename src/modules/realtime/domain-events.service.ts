import { Injectable, Logger } from '@nestjs/common';
import { EventEmitter } from 'node:events';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

/** Catalogue / admin domain events published after successful commits. */
export type DomainEventType =
  | 'product.updated'
  | 'product.removed'
  | 'stock.changed'
  | 'catalog.version'
  | 'order.created'
  | 'order.status_changed'
  | 'stock.low'
  | 'payment.paid';

export interface DomainEvent<T = Record<string, unknown>> {
  type: DomainEventType;
  payload: T;
  id?: string;
  at?: string;
}

const CHANNEL = 'exir:domain-events';

/**
 * Typed publisher. Uses Redis pub/sub when REDIS_URL is set; otherwise an
 * in-process EventEmitter (dev / unit tests). Phase 3 SSE subscribers attach here.
 */
@Injectable()
export class DomainEventsService {
  private readonly logger = new Logger(DomainEventsService.name);
  private readonly local = new EventEmitter();
  private publisher: Redis | null = null;

  constructor(config: ConfigService) {
    const url = config.get<string>('infra.redisUrl')?.trim() ?? '';
    if (url) {
      try {
        this.publisher = new Redis(url, { maxRetriesPerRequest: 1, lazyConnect: true });
        void this.publisher.connect().catch((err) => {
          this.logger.warn(`Redis pub/sub unavailable: ${String(err)}`);
          this.publisher = null;
        });
      } catch {
        this.publisher = null;
      }
    }
  }

  async publish<T extends Record<string, unknown>>(
    type: DomainEventType,
    payload: T,
  ): Promise<void> {
    const event: DomainEvent<T> = {
      type,
      payload,
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
      at: new Date().toISOString(),
    };
    this.local.emit('event', event);
    this.local.emit(type, event);
    if (this.publisher) {
      try {
        await this.publisher.publish(CHANNEL, JSON.stringify(event));
      } catch (err) {
        this.logger.warn(`Failed to publish ${type}: ${String(err)}`);
      }
    }
  }

  /** In-process subscribe (SSE layer / tests). */
  onEvent(listener: (event: DomainEvent) => void): () => void {
    this.local.on('event', listener);
    return () => this.local.off('event', listener);
  }
}
