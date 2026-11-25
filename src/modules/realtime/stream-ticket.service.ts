import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  Injectable,
  Logger,
  OnApplicationShutdown,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

const TTL_MS = 30_000;
const REDIS_KEY_PREFIX = 'stream-ticket:used:';

type TicketPayload = { sub: string; exp: number; nonce: string };

/**
 * Single-use short-lived tickets for EventSource admin SSE
 * (browsers cannot set Authorization headers on EventSource).
 * Used nonces are stored in Redis when available; otherwise an in-memory Set (dev).
 */
@Injectable()
export class StreamTicketService implements OnApplicationShutdown {
  private readonly logger = new Logger(StreamTicketService.name);
  private readonly used = new Set<string>();
  private redis: Redis | null = null;

  constructor(private readonly config: ConfigService) {
    const url = this.config.get<string>('infra.redisUrl')?.trim() ?? '';
    if (url) {
      try {
        this.redis = new Redis(url, { maxRetriesPerRequest: 1, lazyConnect: true });
        void this.redis.connect().catch((err) => {
          this.logger.warn(`Stream ticket Redis unavailable, using memory: ${String(err)}`);
          void this.redis?.quit().catch(() => undefined);
          this.redis = null;
        });
      } catch {
        this.redis = null;
      }
    }
  }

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

  async consume(ticket: string): Promise<{ userId: string }> {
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

    const claimed = await this.claimNonce(payload.nonce, payload.exp);
    if (!claimed) {
      throw new UnauthorizedException('Stream ticket already used');
    }
    return { userId: payload.sub };
  }

  private async claimNonce(nonce: string, exp: number): Promise<boolean> {
    const ttlSec = Math.max(1, Math.ceil((exp - Date.now()) / 1000));
    if (this.redis) {
      try {
        const result = await this.redis.set(
          `${REDIS_KEY_PREFIX}${nonce}`,
          '1',
          'EX',
          ttlSec,
          'NX',
        );
        return result === 'OK';
      } catch (err) {
        this.logger.warn(`Stream ticket Redis claim failed, using memory: ${String(err)}`);
      }
    }
    if (this.used.has(nonce)) return false;
    this.used.add(nonce);
    // Bound memory in long-lived processes; TTL is still enforced via exp check on parse.
    if (this.used.size > 5_000) {
      this.used.clear();
      this.used.add(nonce);
    }
    return true;
  }

  private secret(): string {
    const configured =
      this.config.get<string>('app.streamTicketSecret')?.trim() ||
      this.config.get<string>('auth.accessSecret')?.trim();
    if (!configured) {
      const isProd = this.config.get<boolean>('app.isProd') === true;
      if (isProd) {
        throw new Error('STREAM_TICKET_SECRET or JWT_ACCESS_SECRET required in production');
      }
      return 'dev-stream-ticket';
    }
    return configured;
  }

  onApplicationShutdown(): void {
    void this.redis?.quit().catch(() => undefined);
    this.redis = null;
  }
}
