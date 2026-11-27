import { Controller, Get, Req, Res } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { Public } from '../../common/decorators/current-user.decorator.js';
import { DomainEventsService, type DomainEvent } from './domain-events.service.js';
import { CatalogVersionService } from './catalog-version.service.js';
import { SseConnectionRegistryService } from './sse-connection-registry.service.js';
import { bindSseLifecycle, sseWrite } from './sse-session.util.js';
import { catalogSseCaps } from './sse-caps.js';

const HEARTBEAT_MS = 25_000;
const COALESCE_MS = 350;
const MAX_COALESCE_BUFFER = 256;

const PUBLIC_TYPES = new Set([
  'product.updated',
  'product.removed',
  'stock.changed',
  'catalog.version',
]);

@ApiTags('stream')
@Controller('stream')
export class CatalogStreamController {
  constructor(
    private readonly events: DomainEventsService,
    private readonly catalogVersion: CatalogVersionService,
    private readonly connections: SseConnectionRegistryService,
  ) {}

  /** Test/ops: current open catalogue SSE connections (QA-0022 / FIN-0004). */
  connectionStats(): { global: number; ips: number } {
    return this.connections.snapshot('catalog');
  }

  @Public()
  @SkipThrottle()
  @Get('catalog/capacity')
  @ApiOperation({ summary: 'Whether this client IP may open another catalogue SSE' })
  catalogCapacity(@Req() req: Request) {
    const ip = req.ip || 'unknown';
    const { maxPerIp, maxGlobal } = catalogSseCaps();
    const available = this.connections.wouldAllow('catalog', ip, maxGlobal, maxPerIp);
    return {
      available,
      maxPerIp,
      maxGlobal,
      status: available ? 200 : 503,
    };
  }

  @Public()
  @SkipThrottle()
  @Get('catalog')
  @ApiOperation({ summary: 'Public catalogue SSE (coalesced + heartbeat)' })
  async catalog(@Req() req: Request, @Res() res: Response): Promise<void> {
    const ip = req.ip || 'unknown';
    const { maxPerIp, maxGlobal } = catalogSseCaps();
    if (!this.connections.tryAcquire('catalog', ip, maxGlobal, maxPerIp)) {
      // 429 = per-IP / soft refusal; 503 when global saturated (ops signal).
      const snap = this.connections.snapshot('catalog');
      const status = snap.global >= maxGlobal ? 503 : 429;
      res.status(status).json({
        message: 'Too many SSE connections',
        code: status === 503 ? 'SSE_GLOBAL_CAP' : 'SSE_PER_IP_CAP',
      });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const version = await this.catalogVersion.get();
    if (
      !this.writeEvent(res, 'catalog.version', { version }, `v-${version}`) ||
      !this.writeEvent(
        res,
        'resync',
        {
          reason:
            typeof req.headers['last-event-id'] === 'string' &&
            req.headers['last-event-id'].length > 0
              ? 'last-event-id'
              : 'connect',
          lastId:
            typeof req.headers['last-event-id'] === 'string'
              ? req.headers['last-event-id']
              : null,
          version,
        },
        `resync-${Date.now()}`,
      )
    ) {
      this.connections.release('catalog', ip);
      return;
    }

    let buffer: DomainEvent[] = [];
    let flushTimer: ReturnType<typeof setTimeout> | null = null;
    let heartbeat: ReturnType<typeof setInterval> | null = null;
    let unsub: (() => void) | null = null;

    const teardown = () => {
      if (heartbeat) clearInterval(heartbeat);
      heartbeat = null;
      if (flushTimer) clearTimeout(flushTimer);
      flushTimer = null;
      buffer = [];
      unsub?.();
      unsub = null;
      this.connections.release('catalog', ip);
    };

    const flush = () => {
      flushTimer = null;
      if (buffer.length === 0) return;
      const batch = buffer;
      buffer = [];
      for (const ev of batch) {
        if (!this.writeEvent(res, ev.type, ev.payload, ev.id)) {
          teardown();
          return;
        }
      }
    };

    const onEvent = (ev: DomainEvent) => {
      if (!PUBLIC_TYPES.has(ev.type)) return;
      if (buffer.length >= MAX_COALESCE_BUFFER) buffer.shift();
      buffer.push(ev);
      if (!flushTimer) flushTimer = setTimeout(flush, COALESCE_MS);
    };

    unsub = this.events.onEvent(onEvent);
    heartbeat = setInterval(() => {
      sseWrite(
        res,
        () => {
          res.write(`: heartbeat ${Date.now()}\n\n`);
        },
        teardown,
      );
    }, HEARTBEAT_MS);
    heartbeat.unref?.();

    bindSseLifecycle(req, res, teardown);
  }

  private writeEvent(
    res: Response,
    event: string,
    data: unknown,
    id?: string,
  ): boolean {
    return sseWrite(
      res,
      () => {
        if (id) res.write(`id: ${id}\n`);
        res.write(`event: ${event}\n`);
        res.write(`data: ${JSON.stringify(data)}\n\n`);
      },
      undefined,
    );
  }
}