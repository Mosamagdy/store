import { SkipThrottle } from '@nestjs/throttler';
import {
  Controller,
  ForbiddenException,
  Get,
  Post,
  Query,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import type { Request, Response } from 'express';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { ADMIN_PANEL_ROLES } from '../../common/constants/admin-roles.js';
import { CurrentUser, Public } from '../../common/decorators/current-user.decorator.js';
import type { AuthenticatedUser } from '../../common/types/authenticated-user.type.js';
import type { JwtPayload } from '../auth/strategies/jwt.strategy.js';
import { DomainEventsService, type DomainEvent } from './domain-events.service.js';
import { StreamTicketService } from './stream-ticket.service.js';
import { SseConnectionRegistryService } from './sse-connection-registry.service.js';
import { bindSseLifecycle, sseWrite } from './sse-session.util.js';
import { adminSseCaps } from './sse-caps.js';

const HEARTBEAT_MS = 25_000;

const ADMIN_TYPES = new Set([
  'order.created',
  'order.status_changed',
  'stock.low',
  'payment.paid',
  'payment.refund_required',
  'product.updated',
  'product.removed',
  'stock.changed',
  'catalog.version',
]);

const PANEL_ROLES: readonly Role[] = ADMIN_PANEL_ROLES;

@ApiTags('admin-stream')
@Controller('admin/stream')
export class AdminStreamController {
  constructor(
    private readonly events: DomainEventsService,
    private readonly tickets: StreamTicketService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly connections: SseConnectionRegistryService,
  ) {}

  /** Test/ops: current open SSE connections (QA-0022). */
  connectionStats(): { global: number; ips: number } {
    return this.connections.snapshot('admin');
  }

  @Post('ticket')
  @Roles(...ADMIN_PANEL_ROLES)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Mint a single-use SSE ticket (30s)' })
  ticket(@CurrentUser() user: AuthenticatedUser) {
    return this.tickets.issue(user.id);
  }

  @Public()
  @SkipThrottle()
  @Get()
  @ApiOperation({
    summary:
      'Admin SSE — prefer ?ticket= (EventSource); Bearer JWT accepted when verified + panel role',
  })
  async stream(
    @Query('ticket') ticket: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    try {
      await this.authenticateStream(ticket, req);
    } catch (err) {
      if (err instanceof ForbiddenException) {
        res.status(403).json({ message: err.message || 'Insufficient role' });
        return;
      }
      const message =
        err instanceof UnauthorizedException
          ? err.message || 'Unauthorized'
          : 'ticket or Authorization required';
      res.status(401).json({ message });
      return;
    }

    const ip = req.ip || 'unknown';
    const { maxPerIp, maxGlobal } = adminSseCaps();
    if (!this.connections.tryAcquire('admin', ip, maxGlobal, maxPerIp)) {
      const snap = this.connections.snapshot('admin');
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

    const lastId = req.headers['last-event-id'];
    if (typeof lastId === 'string' && lastId.length > 0) {
      if (
        !this.writeEvent(
          res,
          'resync',
          { reason: 'last-event-id', lastId },
          `resync-${Date.now()}`,
        )
      ) {
        this.connections.release('admin', ip);
        return;
      }
    }

    let heartbeat: ReturnType<typeof setInterval> | null = null;
    let unsub: (() => void) | null = null;

    const teardown = () => {
      if (heartbeat) clearInterval(heartbeat);
      heartbeat = null;
      unsub?.();
      unsub = null;
      this.connections.release('admin', ip);
    };

    const onEvent = (ev: DomainEvent) => {
      if (!ADMIN_TYPES.has(ev.type)) return;
      if (!this.writeEvent(res, ev.type, ev.payload, ev.id)) teardown();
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

  private async authenticateStream(
    ticket: string | undefined,
    req: Request,
  ): Promise<{ userId: string }> {
    const trimmed = ticket?.trim();
    if (trimmed) {
      return this.tickets.consume(trimmed);
    }

    const auth = req.headers.authorization;
    if (!auth?.startsWith('Bearer ')) {
      throw new UnauthorizedException('ticket or Authorization required');
    }
    const token = auth.slice('Bearer '.length).trim();
    if (!token) {
      throw new UnauthorizedException('ticket or Authorization required');
    }

    let payload: JwtPayload;
    try {
      payload = await this.jwt.verifyAsync<JwtPayload>(token, {
        secret: this.config.get<string>('auth.accessSecret'),
      });
    } catch {
      throw new UnauthorizedException('Invalid or expired access token');
    }

    if (!payload?.sub || !payload.role) {
      throw new UnauthorizedException('Invalid or expired access token');
    }
    if (!PANEL_ROLES.includes(payload.role)) {
      throw new ForbiddenException('Insufficient role');
    }
    return { userId: payload.sub };
  }
}