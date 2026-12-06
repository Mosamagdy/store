import {
  ArgumentsHost,
  BadRequestException,
  HttpException,
  HttpStatus,
  NotFoundException,
  UnprocessableEntityException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { AllExceptionsFilter } from './all-exceptions.filter.js';
import { AppException } from '../exceptions/app.exception.js';
import { ErrorCodes } from '../exceptions/error-codes.js';

interface Captured {
  status?: number;
  body?: { error?: { code?: string; message?: string; details?: unknown } };
  headers: Record<string, string>;
  /** Everything the filter wrote to its logger, so leaks can be asserted on. */
  logs: string[];
}

function run(exception: unknown, url = '/x'): Captured {
  const captured: Captured = { logs: [], headers: {} };
  const response = {
    getHeader: (name: string) => captured.headers[name.toLowerCase()],
    setHeader: (name: string, value: string) => {
      captured.headers[name.toLowerCase()] = value;
    },
    status: (s: number) => {
      captured.status = s;
      return { json: (b: Captured['body']) => (captured.body = b) };
    },
  };
  const request = { method: 'GET', url, requestId: 'req-1' };
  const host = {
    switchToHttp: () => ({
      getRequest: () => request,
      getResponse: () => response,
    }),
  } as unknown as ArgumentsHost;

  // Logger writes are noise in a unit test unless the test is about them: the
  // sink below collects the lines instead of printing them.
  const filter = new AllExceptionsFilter();
  const collect = (m: unknown) => captured.logs.push(String(m));
  Object.assign(filter as unknown as { logger: unknown }, {
    logger: { error: collect, warn: collect, log: collect },
  });
  filter.catch(exception, host);
  return captured;
}

describe('AllExceptionsFilter', () => {
  it('passes an AppException code and message through untouched', () => {
    const c = run(
      new AppException({
        code: ErrorCodes.COUPON_INVALID,
        message: 'Coupon is not valid',
        status: HttpStatus.CONFLICT,
      }),
    );
    expect(c.status).toBe(409);
    expect(c.body?.error?.code).toBe('COUPON_INVALID');
    expect(c.body?.error?.message).toBe('Coupon is not valid');
  });

  it('labels a ValidationPipe failure VALIDATION_FAILED with details', () => {
    const c = run(
      new HttpException(
        { message: ['email must be an email'], error: 'Bad Request' },
        400,
      ),
    );
    expect(c.status).toBe(400);
    expect(c.body?.error?.code).toBe('VALIDATION_FAILED');
    expect(c.body?.error?.details).toEqual(['email must be an email']);
  });

  it('gives a hand-thrown BadRequestException a client-actionable code', () => {
    const c = run(new BadRequestException('A carrier is required'));
    expect(c.status).toBe(400);
    expect(c.body?.error?.code).toBe('BAD_REQUEST');
    expect(c.body?.error?.message).toBe('A carrier is required');
  });

  it('maps a NotFoundException to NOT_FOUND', () => {
    const c = run(new NotFoundException('Order not found'));
    expect(c.status).toBe(404);
    expect(c.body?.error?.code).toBe('NOT_FOUND');
  });

  // The framework 4xx codes outside the named set (415, 422) were previously
  // reported as INTERNAL with a masked message, even though the status was a
  // deliberate client refusal with a safe, app-authored message.
  it('reports an unmapped 415 as a client error with its real message, not INTERNAL', () => {
    const c = run(new UnsupportedMediaTypeException('No file received'));
    expect(c.status).toBe(415);
    expect(c.body?.error?.code).toBe('BAD_REQUEST');
    expect(c.body?.error?.message).toBe('No file received');
  });

  it('reports an unmapped 422 as a client error with its real message, not INTERNAL', () => {
    const c = run(
      new UnprocessableEntityException('File content is not a supported image'),
    );
    expect(c.status).toBe(422);
    expect(c.body?.error?.code).toBe('BAD_REQUEST');
    expect(c.body?.error?.message).toBe(
      'File content is not a supported image',
    );
  });

  it('still masks a genuine 5xx as INTERNAL', () => {
    const c = run(
      new HttpException('db exploded', HttpStatus.INTERNAL_SERVER_ERROR),
    );
    expect(c.status).toBe(500);
    expect(c.body?.error?.code).toBe('INTERNAL');
    expect(c.body?.error?.message).toBe('Internal server error');
  });

  it('masks a non-HTTP exception (unknown failure) as INTERNAL', () => {
    const c = run(new Error('something threw deep inside'));
    expect(c.status).toBe(500);
    expect(c.body?.error?.code).toBe('INTERNAL');
    expect(c.body?.error?.message).toBe('Internal server error');
  });

  // R3-0003: PG deadlock (40P01) must not surface as INTERNAL during checkout races.
  it('maps a Prisma raw-query deadlock (40P01) to SERVICE_BUSY', () => {
    const err = Object.assign(
      new Error(
        'Raw query failed. Code: `40P01`. Message: `ERROR: deadlock detected`',
      ),
      {
        name: 'PrismaClientKnownRequestError',
        code: 'P2010',
        meta: { code: '40P01' },
      },
    );
    const c = run(err);
    expect(c.status).toBe(503);
    expect(c.body?.error?.code).toBe('SERVICE_BUSY');
  });

  // R4-0002: SERVICE_BUSY responses must advertise Retry-After for clients.
  it('sets Retry-After on SERVICE_BUSY / 503', () => {
    const err = Object.assign(new Error('deadlock detected'), {
      name: 'PrismaClientKnownRequestError',
      code: 'P2010',
      meta: { code: '40P01' },
    });
    const c = run(err);
    expect(c.status).toBe(503);
    expect(c.body?.error?.code).toBe('SERVICE_BUSY');
    expect(c.headers['retry-after']).toBe('1');
  });

  // The Paymob callback authenticates itself with a signature in the QUERY
  // string, so a log line built from `request.url` would archive that signature.
  it('strips the query string from every log line', () => {
    const c = run(
      new Error('boom'),
      '/api/v1/payments/paymob/webhook?hmac=deadbeefdeadbeef',
    );
    expect(c.logs.length).toBeGreaterThan(0);
    for (const line of c.logs) {
      expect(line).not.toContain('hmac=');
      expect(line).toContain('/api/v1/payments/paymob/webhook');
    }
  });
});
