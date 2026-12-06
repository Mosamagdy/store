import { UnauthorizedException } from '@nestjs/common';
import { StreamTicketService } from './stream-ticket.service.js';

describe('StreamTicketService (QA-0007)', () => {
  const config = {
    get: (key: string) => {
      if (key === 'app.streamTicketSecret') return 'test-stream-secret';
      if (key === 'auth.accessSecret') return 'access';
      if (key === 'infra.redisUrl') return '';
      if (key === 'app.isProd') return false;
      return undefined;
    },
  };

  it('issues a ticket that can be consumed once', async () => {
    const svc = new StreamTicketService(config as never);
    const { ticket, expiresIn } = svc.issue('admin-1');
    expect(expiresIn).toBe(30);
    await expect(svc.consume(ticket)).resolves.toEqual({ userId: 'admin-1' });
    await expect(svc.consume(ticket)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects tampered tickets', async () => {
    const svc = new StreamTicketService(config as never);
    const { ticket } = svc.issue('admin-1');
    const bad = `${ticket.slice(0, -4)}xxxx`;
    await expect(svc.consume(bad)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('binds ticket to the issued user id', async () => {
    const svc = new StreamTicketService(config as never);
    const { ticket } = svc.issue('user-xyz');
    await expect(svc.consume(ticket)).resolves.toEqual({ userId: 'user-xyz' });
  });
});
