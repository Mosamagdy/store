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
  ) {}

  @Post('ticket')
  @Roles(...ADMIN_PANEL_ROLES)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Mint a single-use SSE ticket (30s)' })
  ticket(@CurrentUser() user: AuthenticatedUser) {
    return this.tickets.issue(user.id);
  }

  @Public()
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

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const onEvent = (ev: DomainEvent) => {
      if (!ADMIN_TYPES.has(ev.type)) return;
      if (ev.id) res.write(`id: ${ev.id}\n`);
      res.write(`event: ${ev.type}\n`);
      res.write(`data: ${JSON.stringify(ev.payload)}\n\n`);
    };

    const unsub = this.events.onEvent(onEvent);
    const heartbeat = setInterval(() => {
      res.write(`: heartbeat ${Date.now()}\n\n`);
    }, HEARTBEAT_MS);

    req.on('close', () => {
      clearInterval(heartbeat);
      unsub();
    });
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
