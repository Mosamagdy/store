import { UnauthorizedException } from '@nestjs/common';
import { StreamTicketService } from './stream-ticket.service.js';

describe('StreamTicketService', () => {
  const config = {
    get: (key: string) => {
      if (key === 'app.streamTicketSecret') return 'test-stream-secret';
      if (key === 'auth.accessSecret') return 'access';
      return undefined;
    },
  };

  it('issues a ticket that can be consumed once', () => {
    const svc = new StreamTicketService(config as never);
    const { ticket, expiresIn } = svc.issue('admin-1');
    expect(expiresIn).toBe(30);
    expect(svc.consume(ticket)).toEqual({ userId: 'admin-1' });
    expect(() => svc.consume(ticket)).toThrow(UnauthorizedException);
  });

  it('rejects tampered tickets', () => {
    const svc = new StreamTicketService(config as never);
    const { ticket } = svc.issue('admin-1');
    const bad = `${ticket.slice(0, -4)}xxxx`;
    expect(() => svc.consume(bad)).toThrow(UnauthorizedException);
  });
});
