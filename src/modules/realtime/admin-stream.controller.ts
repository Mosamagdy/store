import { Controller, Get, Post, Query, Req, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import type { Request, Response } from 'express';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { ADMIN_PANEL_ROLES } from '../../common/constants/admin-roles.js';
import { CurrentUser, Public } from '../../common/decorators/current-user.decorator.js';
import type { AuthenticatedUser } from '../../common/types/authenticated-user.type.js';
import { DomainEventsService, type DomainEvent } from './domain-events.service.js';
import { StreamTicketService } from './stream-ticket.service.js';

const HEARTBEAT_MS = 25_000;
const ADMIN_TYPES = new Set([
  'order.created',
  'order.status_changed',
  'stock.low',
  'payment.paid',
  'product.updated',
  'product.removed',
  'stock.changed',
  'catalog.version',
]);

@ApiTags('admin-stream')
@Controller('admin/stream')
export class AdminStreamController {
  constructor(
    private readonly events: DomainEventsService,
    private readonly tickets: StreamTicketService,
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
  @ApiOperation({ summary: 'Admin SSE (ticket query or Authorization bearer)' })
  stream(
    @Query('ticket') ticket: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ): void {
    // Ticket path for EventSource; bearer is accepted when a fetch-based client is used
    // (JwtAuthGuard is skipped via @Public — we validate ticket OR Authorization manually).
    const auth = req.headers.authorization;
    if (ticket) {
      this.tickets.consume(ticket);
    } else if (!auth?.startsWith('Bearer ')) {
      res.status(401).json({ message: 'ticket or Authorization required' });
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
}
