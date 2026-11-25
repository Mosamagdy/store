import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

const TTL_MS = 30_000;

type TicketPayload = { sub: string; exp: number; nonce: string };

/**
 * Single-use short-lived tickets for EventSource admin SSE
 * (browsers cannot set Authorization headers on EventSource).
 */
@Injectable()
export class StreamTicketService {
  private readonly used = new Set<string>();

  constructor(private readonly config: ConfigService) {}

  issue(userId: string): { ticket: string; expiresIn: number } {
    const secret = this.secret();
    const payload: TicketPayload = {
      sub: userId,
      exp: Date.now() + TTL_MS,
      nonce: randomBytes(12).toString('hex'),
    };
    const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const sig = createHmac('sha256', secret).update(body).digest('base64url');
    return { ticket: `${body}.${sig}`, expiresIn: Math.floor(TTL_MS / 1000) };
  }

  consume(ticket: string): { userId: string } {
    const secret = this.secret();
    const [body, sig] = ticket.split('.');
    if (!body || !sig) throw new UnauthorizedException('Invalid stream ticket');
    const expected = createHmac('sha256', secret).update(body).digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      throw new UnauthorizedException('Invalid stream ticket');
    }
    let payload: TicketPayload;
    try {
      payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as TicketPayload;
    } catch {
      throw new UnauthorizedException('Invalid stream ticket');
    }
    if (!payload.sub || payload.exp < Date.now()) {
      throw new UnauthorizedException('Stream ticket expired');
    }
    if (this.used.has(payload.nonce)) {
      throw new UnauthorizedException('Stream ticket already used');
    }
    this.used.add(payload.nonce);
    // Bound memory: drop old entries opportunistically
    if (this.used.size > 5_000) this.used.clear();
    return { userId: payload.sub };
  }

  private secret(): string {
    return (
      this.config.get<string>('app.streamTicketSecret')?.trim() ||
      this.config.get<string>('auth.accessSecret') ||
      'dev-stream-ticket'
    );
  }
}
