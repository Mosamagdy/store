import { REDIRECT_METADATA } from '@nestjs/common/constants';
import { StreamableFile } from '@nestjs/common';
import { of, firstValueFrom } from 'rxjs';
import type { CallHandler, ExecutionContext } from '@nestjs/common';
import { ResponseEnvelopeInterceptor } from './response-envelope.interceptor.js';

/** Runs the interceptor for one handler + one returned value. */
function run(handler: unknown, value: unknown): Promise<unknown> {
  const interceptor = new ResponseEnvelopeInterceptor();
  const context = { getHandler: () => handler } as unknown as ExecutionContext;
  const next = { handle: () => of(value) } as unknown as CallHandler;
  return firstValueFrom(interceptor.intercept(context, next));
}

describe('ResponseEnvelopeInterceptor', () => {
  it('wraps a plain payload', async () => {
    await expect(run(() => undefined, { id: '1' })).resolves.toEqual({
      data: { id: '1' },
      meta: null,
    });
  });

  it('wraps a null payload as data:null', async () => {
    await expect(run(() => undefined, undefined)).resolves.toEqual({
      data: null,
      meta: null,
    });
  });

  it('does not double-wrap a payload that already carries meta', async () => {
    const envelope = { data: [1, 2], meta: { total: 2 } };
    await expect(run(() => undefined, envelope)).resolves.toBe(envelope);
  });

  it('leaves files and streams alone', async () => {
    const file = new StreamableFile(Buffer.from('x'));
    await expect(run(() => undefined, file)).resolves.toBe(file);
  });

  it('never envelopes a redirect payload', async () => {
    // Regression: wrapping { statusCode, url } hid the url from Nest, which then
    // redirected to its empty default — a 302 with an empty Location header, so
    // the browser return from the payment gateway went nowhere.
    const handler = () => undefined;
    Reflect.defineMetadata(
      REDIRECT_METADATA,
      { statusCode: undefined, url: '' },
      handler,
    );
    const result = { statusCode: 302, url: 'https://shop.test/payment/return' };
    await expect(run(handler, result)).resolves.toBe(result);
  });
});
