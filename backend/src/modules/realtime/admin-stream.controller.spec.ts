/**
 * QA-0001: admin SSE auth (Bearer + ticket). Mocks @nestjs/throttler so the
 * controller can load under Jest's ESM vm (throttler pulls Nest CJS/ESM edges).
 */
import { Role } from '@prisma/client';
import { UnauthorizedException, ForbiddenException } from '@nestjs/common';
import { SseConnectionRegistryService } from './sse-connection-registry.service.js';

await jest.unstable_mockModule('@nestjs/throttler', () => ({
  SkipThrottle: () => () => undefined,
  Throttle: () => () => undefined,
}));

const { AdminStreamController } = await import('./admin-stream.controller.js');

describe('AdminStreamController (QA-0001)', () => {
  const events = { onEvent: jest.fn(() => () => undefined) };
  const tickets = {
    consume: jest.fn(),
    issue: jest.fn(),
  };
  const jwt = {
    verifyAsync: jest.fn(),
  };
  const config = {
    get: (key: string) => (key === 'auth.accessSecret' ? 'test-access-secret' : undefined),
  };
  let connections: SseConnectionRegistryService;

  let controller: InstanceType<typeof AdminStreamController>;

  beforeEach(() => {
    jest.clearAllMocks();
    connections = new SseConnectionRegistryService();
    controller = new AdminStreamController(
      events as never,
      tickets as never,
      jwt as never,
      config as never,
      connections,
    );
  });

  function mockRes() {
    const res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
      setHeader: jest.fn(),
      flushHeaders: jest.fn(),
      write: jest.fn(),
      on: jest.fn(),
      off: jest.fn(),
    };
    return res;
  }

  function mockReq(auth?: string) {
    return {
      headers: { authorization: auth },
      ip: '127.0.0.1',
      on: jest.fn(),
      off: jest.fn(),
    };
  }

  it('rejects garbage Bearer without validating as authenticated (401)', async () => {
    jwt.verifyAsync.mockRejectedValue(new Error('invalid'));
    const res = mockRes();
    await controller.stream(undefined, mockReq('Bearer garbage') as never, res as never);
    expect(jwt.verifyAsync).toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.setHeader).not.toHaveBeenCalledWith(
      'Content-Type',
      expect.stringContaining('text/event-stream'),
    );
  });

  it('rejects missing ticket and Authorization (401)', async () => {
    const res = mockRes();
    await controller.stream(undefined, mockReq(undefined) as never, res as never);
    expect(res.status).toHaveBeenCalledWith(401);
  });

  it('rejects CUSTOMER JWT with 403', async () => {
    jwt.verifyAsync.mockResolvedValue({
      sub: 'cust-1',
      email: 'c@x.com',
      role: Role.CUSTOMER,
      isGuest: false,
    });
    const res = mockRes();
    await controller.stream(undefined, mockReq('Bearer customer.jwt') as never, res as never);
    expect(res.status).toHaveBeenCalledWith(403);
  });

  it('opens stream for ADMIN JWT', async () => {
    jwt.verifyAsync.mockResolvedValue({
      sub: 'admin-1',
      email: 'a@x.com',
      role: Role.ADMIN,
      isGuest: false,
    });
    const res = mockRes();
    await controller.stream(undefined, mockReq('Bearer admin.jwt') as never, res as never);
    expect(res.setHeader).toHaveBeenCalledWith(
      'Content-Type',
      'text/event-stream; charset=utf-8',
    );
    expect(events.onEvent).toHaveBeenCalled();
  });

  it('opens stream for STAFF JWT', async () => {
    jwt.verifyAsync.mockResolvedValue({
      sub: 'staff-1',
      email: 's@x.com',
      role: Role.STAFF,
      isGuest: false,
    });
    const res = mockRes();
    await controller.stream(undefined, mockReq('Bearer staff.jwt') as never, res as never);
    expect(res.setHeader).toHaveBeenCalledWith(
      'Content-Type',
      'text/event-stream; charset=utf-8',
    );
  });

  it('consumes ticket and opens stream; maps Unauthorized from ticket', async () => {
    tickets.consume.mockResolvedValue({ userId: 'admin-1' });
    const res = mockRes();
    await controller.stream('good.ticket', mockReq(undefined) as never, res as never);
    expect(tickets.consume).toHaveBeenCalledWith('good.ticket');
    expect(res.setHeader).toHaveBeenCalledWith(
      'Content-Type',
      'text/event-stream; charset=utf-8',
    );
  });

  it('maps ticket reuse to 401', async () => {
    tickets.consume.mockRejectedValue(new UnauthorizedException('Stream ticket already used'));
    const res = mockRes();
    await controller.stream('used.ticket', mockReq(undefined) as never, res as never);
    expect(res.status).toHaveBeenCalledWith(401);
  });

  it('maps Forbidden from ticket path if thrown', async () => {
    tickets.consume.mockRejectedValue(new ForbiddenException('nope'));
    const res = mockRes();
    await controller.stream('bad', mockReq(undefined) as never, res as never);
    expect(res.status).toHaveBeenCalledWith(403);
  });
});
