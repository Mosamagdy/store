import {
  CallHandler,
  ExecutionContext,
  HttpException,
  Injectable,
  Logger,
  NestInterceptor,
} from '@nestjs/common';
import { Observable, tap } from 'rxjs';
import type { RequestContext } from '../types/request-context.type.js';

/**
 * Structured access logging: method, path, status, duration, requestId.
 * Query strings and bodies are never logged (they may carry tokens or PII).
 */
@Injectable()
export class LoggingInterceptor implements NestInterceptor {
  private readonly logger = new Logger('HTTP');

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<RequestContext>();
    const startedAt = process.hrtime.bigint();
    const { method, url } = request;
    // Express' `request.url` is path + query string, and the query string is
    // exactly where a provider puts its signature (`?hmac=…`). Stripping it here
    // is what makes the promise above true.
    const pathname = url.split('?')[0];
    const requestId = request.requestId ?? '-';

    return next.handle().pipe(
      tap({
        next: () => this.log(method, pathname, requestId, startedAt, 200),
        error: (err: unknown) => {
          const status = err instanceof HttpException ? err.getStatus() : 500;
          this.log(method, pathname, requestId, startedAt, status);
        },
      }),
    );
  }

  private log(method: string, url: string, requestId: string, startedAt: bigint, status: number): void {
    const ms = Number(process.hrtime.bigint() - startedAt) / 1e6;
    const line = `${method} ${url} ${status} ${ms.toFixed(1)}ms rid=${requestId}`;
    if (status >= 500) this.logger.error(line);
    else if (status >= 400) this.logger.warn(line);
    else this.logger.log(line);
  }
}
