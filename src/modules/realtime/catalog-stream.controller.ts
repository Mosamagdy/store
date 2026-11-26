import { Controller, Get, Req, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { Public } from '../../common/decorators/current-user.decorator.js';
import { DomainEventsService, type DomainEvent } from './domain-events.service.js';
import { CatalogVersionService } from './catalog-version.service.js';

const HEARTBEAT_MS = 25_000;
const COALESCE_MS = 350;
const MAX_PER_IP = 3;
const MAX_GLOBAL = 500;

const PUBLIC_TYPES = new Set([
  'product.updated',
  'product.removed',
  'stock.changed',
  'catalog.version',
]);

@ApiTags('stream')
@Controller('stream')
export class CatalogStreamController {
  private globalConnections = 0;
  private readonly perIp = new Map<string, number>();

  constructor(
    private readonly events: DomainEventsService,
    private readonly catalogVersion: CatalogVersionService,
  ) {}

  @Public()
  @Get('catalog')
  @ApiOperation({ summary: 'Public catalogue SSE (coalesced + heartbeat)' })
  async catalog(@Req() req: Request, @Res() res: Response): Promise<void> {
    const ip = req.ip || 'unknown';
    if (this.globalConnections >= MAX_GLOBAL || (this.perIp.get(ip) ?? 0) >= MAX_PER_IP) {
      res.status(429).json({ message: 'Too many SSE connections' });
      return;
    }

    this.globalConnections += 1;
    this.perIp.set(ip, (this.perIp.get(ip) ?? 0) + 1);

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const version = await this.catalogVersion.get();
    this.writeEvent(res, 'catalog.version', { version }, `v-${version}`);

    // Always hint clients to reconcile after connect (covers PF-0002 deferral gap
    // and Last-Event-ID reconnects — EventSource may omit the header on first open).
    const lastId = req.headers['last-event-id'];
    const reason =
      typeof lastId === 'string' && lastId.length > 0 ? 'last-event-id' : 'connect';
    this.writeEvent(
      res,
      'resync',
      { reason, lastId: typeof lastId === 'string' ? lastId : null, version },
      `resync-${Date.now()}`,
    );

    let buffer: DomainEvent[] = [];
    let flushTimer: ReturnType<typeof setTimeout> | null = null;

    const flush = () => {
      flushTimer = null;
      if (buffer.length === 0) return;
      const batch = buffer;
      buffer = [];
      for (const ev of batch) {
        this.writeEvent(res, ev.type, ev.payload, ev.id);
      }
    };

    const onEvent = (ev: DomainEvent) => {
      if (!PUBLIC_TYPES.has(ev.type)) return;
      buffer.push(ev);
      if (!flushTimer) flushTimer = setTimeout(flush, COALESCE_MS);
    };

    const unsub = this.events.onEvent(onEvent);
    const heartbeat = setInterval(() => {
      res.write(`: heartbeat ${Date.now()}\n\n`);
    }, HEARTBEAT_MS);

    const cleanup = () => {
      clearInterval(heartbeat);
      if (flushTimer) clearTimeout(flushTimer);
      unsub();
      this.globalConnections = Math.max(0, this.globalConnections - 1);
      const n = (this.perIp.get(ip) ?? 1) - 1;
      if (n <= 0) this.perIp.delete(ip);
      else this.perIp.set(ip, n);
    };

    req.on('close', cleanup);
  }

  private writeEvent(
    res: Response,
    event: string,
    data: unknown,
    id?: string,
  ): void {
    if (id) res.write(`id: ${id}\n`);
    res.write(`event: ${event}\n`);
    res.write(`data: ${JSON.stringify(data)}\n\n`);
  }
}
