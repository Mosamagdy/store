import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  StreamableFile,
} from '@nestjs/common';
import { REDIRECT_METADATA } from '@nestjs/common/constants';
import { Observable, map } from 'rxjs';

export interface Envelope<T> {
  data: T;
  meta: Record<string, unknown> | null;
}

/**
 * Wraps successful responses as { data, meta }. Controllers that need to supply
 * pagination metadata return { data, meta } themselves — the interceptor passes
 * that shape through untouched. Files/streams and already-wrapped payloads are
 * not double-wrapped.
 */
@Injectable()
export class ResponseEnvelopeInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    // A @Redirect() handler must return { statusCode, url } verbatim: Nest reads
    // those two fields to build the Location header. Enveloping it turned the
    // header into an empty string, so the browser return from the payment
    // gateway landed nowhere while still answering a convincing 302.
    const isRedirect = !!Reflect.getMetadata(
      REDIRECT_METADATA,
      context.getHandler(),
    );
    return next.handle().pipe(
      map((value: unknown) => {
        if (isRedirect) return value;
        if (value instanceof StreamableFile) return value;
        if (isEnvelope(value)) return value;
        return { data: value ?? null, meta: null } satisfies Envelope<unknown>;
      }),
    );
  }
}

function isEnvelope(value: unknown): value is Envelope<unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    'data' in value &&
    'meta' in value
  );
}
