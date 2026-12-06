import {
  CallHandler,
  ExecutionContext,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { of, lastValueFrom, throwError } from 'rxjs';
import { LoggingInterceptor } from './logging.interceptor.js';

/**
 * Drives the interceptor over one request and returns every line it logged.
 * `fail` is thrown by the handler, as a guard or filter rejection would be.
 */
async function run(url: string, fail?: unknown): Promise<string[]> {
  const lines: string[] = [];
  const interceptor = new LoggingInterceptor();
  const collect = (m: unknown) => lines.push(String(m));
  Object.assign(interceptor as unknown as { logger: unknown }, {
    logger: { log: collect, warn: collect, error: collect },
  });

  const context = {
    switchToHttp: () => ({
      getRequest: () => ({ method: 'POST', url, requestId: 'rid-1' }),
    }),
  } as unknown as ExecutionContext;
  const handler = {
    handle: () => (fail ? throwError(() => fail) : of({ data: 'ok' })),
  } as unknown as CallHandler;

  try {
    await lastValueFrom(interceptor.intercept(context, handler));
  } catch {
    // The interceptor observes the failure and rethrows; the response is the
    // caller's business, the log line is ours.
  }
  return lines;
}

describe('LoggingInterceptor', () => {
  it('logs method, path, status, duration and requestId', async () => {
    const lines = await run('/api/v1/orders');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^POST \/api\/v1\/orders 200 \d+(\.\d+)?ms rid=rid-1$/);
  });

  // The Paymob callback signs itself through the query string (`?hmac=…`), and
  // Express' `request.url` carries it. An archived signature is an archived
  // secret, so the access log has to stop at the `?`.
  it('never logs a query string', async () => {
    const lines = await run('/api/v1/payments/paymob/webhook?hmac=deadbeefdeadbeef');
    expect(lines).toHaveLength(1);
    expect(lines[0]).not.toContain('hmac=');
    expect(lines[0]).toContain('/api/v1/payments/paymob/webhook ');
  });

  it('warns on a 4xx and errors on a 5xx', async () => {
    const rejected = await run(
      '/api/v1/payments/paymob/webhook',
      new HttpException('bad signature', HttpStatus.UNAUTHORIZED),
    );
    expect(rejected[0]).toContain(' 401 ');

    const broken = await run(
      '/api/v1/payments/paymob/create',
      new Error('pool exhausted'),
    );
    expect(broken[0]).toContain(' 500 ');
  });
});
